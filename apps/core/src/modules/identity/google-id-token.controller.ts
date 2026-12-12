import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Public } from '@area/auth-kit';
import { googleIdTokenSignInRequest, sessionTokenResponse } from '@area/contracts';
import { APIError } from 'better-auth/api';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import type { Auth } from './auth.ts';
import { AUTH } from './identity.tokens.ts';

class GoogleIdTokenSignInDto extends createZodDto(googleIdTokenSignInRequest) {}
class SessionTokenDto extends createZodDto(sessionTokenResponse) {}

/** Better Auth error codes of an ID token sign-in, mapped to our HTTP answers. */
const REJECTED_TOKEN = new Set([
  'INVALID_TOKEN',
  'FAILED_TO_GET_USER_INFO',
  'USER_EMAIL_NOT_FOUND',
]);

/**
 * Google sign-in on Android (#127, ADR-0019): Credential Manager gives the app a Google ID token,
 * core verifies it (signature, issuer, audience = web client ID, expiry, nonce when sent) and
 * answers with a Bearer session. Same account linking rules as the web flow.
 */
@ApiTags('auth')
@Public()
@Controller('auth/google')
export class GoogleIdTokenController {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  @Post('id-token')
  @HttpCode(200)
  // Per client IP only: there is no identifier before the token is verified.
  @UseGuards(ThrottlerGuard)
  // Until #117 registers the pipe globally.
  @UsePipes(ZodValidationPipe)
  @ApiOkResponse({ type: SessionTokenDto, description: 'Signed in; no cookie is set' })
  @ApiBadRequestResponse({ description: 'Malformed body' })
  @ApiUnauthorizedResponse({
    description: 'Invalid, expired or foreign ID token, or a nonce that does not match',
  })
  @ApiForbiddenResponse({ description: 'Google has not verified this email address' })
  @ApiConflictResponse({
    description: 'An unconfirmed local account uses this email: confirm it, or wait 24 h',
  })
  @ApiServiceUnavailableResponse({ description: 'Google sign-in is not configured' })
  async signIn(
    @Body() { idToken, nonce }: GoogleIdTokenSignInDto,
    @Headers() headers: Record<string, string | undefined>,
  ): Promise<SessionTokenDto> {
    try {
      const { headers: out } = await this.auth.api.signInSocial({
        // Only the token and nonce: Better Auth would also accept a client-supplied `user`,
        // `accessToken` and `refreshToken`, which the contract never lets through.
        body: {
          provider: 'google',
          idToken: nonce ? { token: idToken, nonce } : { token: idToken },
        },
        // Session metadata only (user agent, client IP set by Traefik). No cookie: mobile client.
        headers: new globalThis.Headers(
          Object.entries({
            'user-agent': headers['user-agent'],
            'x-forwarded-for': headers['x-forwarded-for'],
          }).filter((e): e is [string, string] => e[1] !== undefined),
        ),
        returnHeaders: true,
      });
      const token = out.get('set-auth-token');
      if (!token) throw new Error('Better Auth signed in without issuing a Bearer token');
      return { token };
    } catch (error) {
      throw toHttpError(error);
    }
  }
}

function toHttpError(error: unknown): unknown {
  if (!(error instanceof APIError)) return error;
  const code = (error.body as { code?: string } | undefined)?.code;
  if (code === 'PROVIDER_NOT_FOUND') {
    return new ServiceUnavailableException('Google sign-in is not configured');
  }
  if (code && REJECTED_TOKEN.has(code)) return new UnauthorizedException('Invalid Google ID token');
  if (code === 'EMAIL_NOT_VERIFIED') {
    return new ForbiddenException('Google has not verified this email address');
  }
  if (code === 'OAUTH_LINK_ERROR') {
    return new ConflictException('An unconfirmed account already uses this email');
  }
  return error;
}
