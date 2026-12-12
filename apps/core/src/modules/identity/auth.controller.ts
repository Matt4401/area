import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser, type Principal, Public } from '@area/auth-kit';
import { currentUserResponse, loginRequest, loginResponse } from '@area/contracts';
import { APIError } from 'better-auth/api';
import type { FastifyReply } from 'fastify';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import type { Auth } from './auth.ts';
import { AUTH } from './identity.tokens.ts';
import { Users } from './users.ts';

class LoginDto extends createZodDto(loginRequest) {}
class LoginResponseDto extends createZodDto(loginResponse) {}
class CurrentUserDto extends createZodDto(currentUserResponse) {}

type RawHeaders = Record<string, string | string[] | undefined>;

/** Session metadata Better Auth records (user agent, client IP set by Traefik). */
function metadataHeaders(headers: RawHeaders): globalThis.Headers {
  const out = new globalThis.Headers();
  for (const name of ['user-agent', 'x-forwarded-for']) {
    const value = headers[name];
    if (typeof value === 'string') out.set(name, value);
  }
  return out;
}

/** The credentials of the current request only. */
function credentialHeaders(headers: RawHeaders): globalThis.Headers {
  const out = new globalThis.Headers();
  for (const name of ['cookie', 'authorization']) {
    const value = headers[name];
    if (typeof value === 'string') out.set(name, value);
  }
  return out;
}

/** Same answer whether the account exists or not, and whether the password or the name is wrong. */
const invalidCredentials = () =>
  new UnauthorizedException({
    statusCode: 401,
    code: 'invalid_credentials',
    message: 'Wrong identifier or password',
  });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly users: Users,
  ) {}

  /**
   * Local login with an email or a username (ADR-0019). Usernames cannot contain `@`, so the
   * identifier picks the method. Web: session cookie only. Mobile: Bearer token, no cookie.
   */
  @Public()
  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  // Until #117 registers the pipe globally.
  @UsePipes(ZodValidationPipe)
  @ApiOkResponse({ type: LoginResponseDto })
  @ApiBadRequestResponse({ description: 'Malformed body' })
  @ApiUnauthorizedResponse({ description: '`invalid_credentials`, whatever was wrong' })
  @ApiForbiddenResponse({ description: '`email_not_confirmed`: the client can offer a resend' })
  @ApiTooManyRequestsResponse({
    description: 'Too many attempts from this client or for this account',
  })
  async login(
    @Body() { identifier, password, client }: LoginDto,
    @Headers() headers: RawHeaders,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseDto> {
    const request = { headers: metadataHeaders(headers), returnHeaders: true } as const;
    let result;
    try {
      result = identifier.includes('@')
        ? await this.auth.api.signInEmail({ ...request, body: { email: identifier, password } })
        : await this.auth.api.signInUsername({
            ...request,
            body: { username: identifier, password },
          });
    } catch (error) {
      throw toLoginError(error);
    }
    const { headers: out, response } = result;
    if (!response) throw invalidCredentials();
    const user = await this.users.current(response.user.id);
    if (!user) throw invalidCredentials();
    if (client === 'web') {
      reply.header('set-cookie', out.getSetCookie());
      return { user };
    }
    const token = out.get('set-auth-token');
    if (!token) throw new Error('Better Auth signed in without issuing a Bearer token');
    return { user, token };
  }

  /** Revokes the current session in the database; on web, also clears the cookie. */
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Session revoked' })
  @ApiUnauthorizedResponse({ description: 'No valid session' })
  async logout(
    @Headers() headers: RawHeaders,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const { headers: out } = await this.auth.api.signOut({
      headers: credentialHeaders(headers),
      returnHeaders: true,
    });
    const cleared = out.getSetCookie();
    if (cleared.length > 0) reply.header('set-cookie', cleared);
  }

  @Get('me')
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiUnauthorizedResponse({ description: 'No valid session' })
  async me(@CurrentUser() principal: Principal): Promise<CurrentUserDto> {
    const user = await this.users.current(principal.userId);
    // The session outlived its user: should not happen (sessions cascade on delete).
    if (!user) throw new NotFoundException();
    return user;
  }
}

function toLoginError(error: unknown): unknown {
  if (!(error instanceof APIError)) return error;
  const code = (error.body as { code?: string } | undefined)?.code;
  if (code === 'EMAIL_NOT_VERIFIED') {
    return new ForbiddenException({
      statusCode: 403,
      code: 'email_not_confirmed',
      message: 'Confirm your email address before logging in',
    });
  }
  // Wrong password, unknown email or username, password too long or too short.
  if (error.statusCode === 401 || error.statusCode === 400) return invalidCredentials();
  return error;
}
