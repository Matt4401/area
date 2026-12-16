import { Controller, Delete, Get, HttpCode, Param, Req, Res } from '@nestjs/common';
import { ApiFoundResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal } from '@area/auth-kit';
import { connectionsResponse } from '@area/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { Connections } from './connections.service.ts';

class ConnectionsResponseDto extends createZodDto(connectionsResponse) {}

const NO_SESSION = '`unauthorized`: no valid session';

/**
 * The user's connections to OAuth2 services (ADR-0023). `authorize` and `callback` are browser
 * navigations: they answer with redirects, carry the session cookie (`SameSite=Lax`) and never
 * show the user JSON for a failed connection.
 */
@ApiTags('connections')
@Controller('connections')
export class ConnectionsController {
  constructor(private readonly connections: Connections) {}

  @Get()
  @ApiOkResponse({ type: ConnectionsResponseDto })
  @ApiProblems({ 401: NO_SESSION })
  list(@CurrentUser() { userId }: Principal): Promise<ConnectionsResponseDto> {
    return this.connections.list(userId);
  }

  /** Redirects to the provider's consent page. */
  @Get(':service/authorize')
  @ApiFoundResponse({ description: "To the provider's consent page" })
  @ApiProblems({
    401: NO_SESSION,
    404: '`unknown_service`: no OAuth2 service by that name',
    409: '`not_connectable`: the server has no OAuth2 client for it',
  })
  async authorize(
    @CurrentUser() { userId }: Principal,
    @Param('service') service: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await reply.redirect((await this.connections.authorize(userId, service)).toString(), 302);
  }

  /**
   * The provider's redirect; sends the user to `/connections?service=…&result=…`, or on a first
   * connection to the page where they choose what AREA can reach, when the service has one.
   */
  @Get(':service/callback')
  @ApiFoundResponse({
    description:
      "To the web page `/connections?service=<service>&result=<connectionResult>`, or to the service's `installUrl` on a first connection",
  })
  @ApiProblems({ 401: NO_SESSION })
  async callback(
    @CurrentUser() { userId }: Principal,
    @Param('service') service: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    // Only the query matters: the path is checked by routing, the origin by the provider.
    const callback = new URL(request.url, 'http://callback.invalid');
    await reply.redirect(await this.connections.callback(userId, service, callback), 302);
  }

  /** Revokes the grant when the provider supports it, then deletes the tokens. Idempotent. */
  @Delete(':service')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Not connected anymore' })
  @ApiProblems({ 401: NO_SESSION })
  disconnect(@CurrentUser() { userId }: Principal, @Param('service') service: string) {
    return this.connections.disconnect(userId, service);
  }
}
