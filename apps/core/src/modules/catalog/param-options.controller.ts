import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser, type Principal } from '@area/auth-kit';
import { paramOptionsRequest, paramOptionsResponse } from '@area/contracts';
import { connectorQueue, MessagingClient } from '@area/messaging';
import type { FastifyReply } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { CatalogReader } from './catalog.reader.ts';

class ParamOptionsRequestDto extends createZodDto(paramOptionsRequest) {}
class ParamOptionsResponseDto extends createZodDto(paramOptionsResponse) {}

const MINUTE = 60_000;
/**
 * Each call reaches the service with the user's token: 30 per user per minute is plenty for
 * forms (a few lists each), and per client IP a looser 120, since an office shares one IP.
 */
export const PARAM_OPTIONS_LIMITS = {
  user: { limit: 30, ttl: MINUTE },
  ip: { limit: 120, ttl: MINUTE },
};

const unavailable = () =>
  new ServiceUnavailableException({
    code: 'service_unavailable',
    message: 'The service did not answer; try again later',
  });

/**
 * Options of a dynamic `select` parameter, fetched by its connector from the user's own
 * account (#170, ADR-0020). Asked on every call: never cached, so never shared between users.
 */
@ApiTags('catalog')
@Controller('catalog/nodes/:ref/params/:key')
export class ParamOptionsController {
  private readonly logger = new Logger('ParamOptions');

  constructor(
    private readonly reader: CatalogReader,
    private readonly messaging: MessagingClient,
  ) {}

  @Post('options')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle(PARAM_OPTIONS_LIMITS)
  @ApiOkResponse({ type: ParamOptionsResponseDto })
  @ApiProblems({
    400: '`dependency_missing`: a parameter it `dependsOn` has no value yet',
    401: '`unauthorized`: no valid session',
    404: '`not_found`: no such node, or the parameter is not a dynamic select',
    409: '`not_connected`: connect the service first. `connection_revoked`: reconnect it',
    429: '`too_many_requests`: more than 30 lists a minute for this user, or 120 for this IP',
    503: '`service_unavailable`: the connector is down or did not answer in time',
  })
  async options(
    @CurrentUser() { userId }: Principal,
    @Param('ref') ref: string,
    @Param('key') key: string,
    @Body() { values }: ParamOptionsRequestDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ParamOptionsResponseDto> {
    // Options belong to one user: no browser or proxy may keep them.
    reply.header('cache-control', 'no-store');

    const found = await this.reader.node(ref);
    const param = found?.node.params.find((p) => p.key === key);
    if (!found || param?.type !== 'select' || !('source' in param) || param.source !== 'dynamic') {
      throw new NotFoundException({ code: 'not_found', message: 'No such dynamic parameter' });
    }
    const dependsOn = param.dependsOn ?? [];
    const missing = dependsOn.filter((dep) => !values[dep]);
    if (missing.length > 0) {
      throw new BadRequestException({
        code: 'dependency_missing',
        message: `Choose ${missing.join(', ')} first`,
      });
    }
    if (!(await this.reader.isAvailable(found.service))) throw unavailable();

    let answer;
    try {
      answer = await this.messaging.request(
        connectorQueue(found.service),
        {
          id: crypto.randomUUID(),
          type: 'options.request',
          version: 1,
          occurredAt: new Date().toISOString(),
          // Only the values it depends on leave core.
          payload: {
            userId,
            node: ref,
            param: key,
            values: Object.fromEntries(dependsOn.map((dep) => [dep, values[dep]!])),
          },
        },
        'options.reply.v1',
      );
    } catch (error) {
      this.logger.warn(`${ref}#${key}: ${found.service} did not answer (${(error as Error).name})`);
      throw unavailable();
    }
    const { payload } = answer;
    if (payload.status === 'ok') return { options: payload.options };
    if (payload.code === 'not_connected') {
      throw new ConflictException({ code: 'not_connected', message: 'Connect the service first' });
    }
    if (payload.code === 'revoked') {
      throw new ConflictException({
        code: 'connection_revoked',
        message: 'The service refused access: reconnect it',
      });
    }
    throw unavailable();
  }
}
