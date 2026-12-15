import { Controller, Get, Headers, Inject, Logger, Query, Res, UseGuards } from '@nestjs/common';
import { ApiFoundResponse, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '@area/auth-kit';
import { ConfigService } from '@area/config';
import { googleStartQuery } from '@area/contracts';
import type { FastifyReply } from 'fastify';
import { createZodDto } from 'nestjs-zod';
import { ApiProblems } from '#modules/gateway/http/api-problems.decorator.ts';
import { type Auth, WEB_LOGIN_PATH } from './auth.ts';
import { betterAuthCode } from './better-auth-error.ts';
import { AUTH } from './identity.tokens.ts';

class GoogleStartQueryDto extends createZodDto(googleStartQuery) {}

/** Where the web client lands when no `redirect` is given. */
const WEB_HOME_PATH = '/';

/**
 * Google sign-in on the web (#126, ADR-0021): a top-level navigation from the web client.
 * Better Auth creates the state, PKCE verifier and nonce, keeps them server-side and binds them
 * to this browser with a signed cookie; core forwards that cookie and redirects to Google.
 * The callback (`/api/auth/callback/google`, auth-callback.ts) then sets the session cookie and
 * sends the user to `redirect`, or to the login page with `?error=<code>` when it fails.
 */
@ApiTags('auth')
@Public()
@Controller('auth/google')
export class GoogleStartController {
  private readonly logger = new Logger('GoogleSignIn');
  private readonly webOrigin: string;

  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    config: ConfigService,
  ) {
    this.webOrigin = config.getOrThrow<string>('WEB_ORIGIN');
  }

  @Get('start')
  // Per client IP: each start writes a pending state row.
  @UseGuards(ThrottlerGuard)
  @ApiFoundResponse({
    description:
      "Redirects to Google's consent page, or to the web login page with `?error=google_unavailable` when Google sign-in is not configured",
  })
  @ApiProblems({
    400: '`validation_failed`: `redirect` is not a path of the web client',
    429: '`too_many_requests`: too many attempts from this client',
  })
  async start(
    @Query() { redirect }: GoogleStartQueryDto,
    @Headers() headers: Record<string, string | undefined>,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const back = `${this.webOrigin}${redirect ?? WEB_HOME_PATH}`;
    const loginPage = `${this.webOrigin}${WEB_LOGIN_PATH}`;
    try {
      const { headers: out, response } = await this.auth.api.signInSocial({
        body: {
          provider: 'google',
          callbackURL: back,
          newUserCallbackURL: back,
          errorCallbackURL: loginPage,
          disableRedirect: true,
        },
        // Only what Better Auth reads to check the origin and to bind the state to the browser.
        headers: new globalThis.Headers(
          Object.entries({
            cookie: headers['cookie'],
            origin: headers['origin'],
            'user-agent': headers['user-agent'],
            'x-forwarded-for': headers['x-forwarded-for'],
          }).filter((e): e is [string, string] => e[1] !== undefined),
        ),
        returnHeaders: true,
      });
      if (!response.url) throw new Error('Better Auth returned no authorization URL');
      // The signed state cookie: the callback refuses a state this browser did not start.
      for (const cookie of out.getSetCookie()) reply.header('set-cookie', cookie);
      await reply.redirect(response.url, 302);
    } catch (error) {
      if (betterAuthCode(error) !== 'PROVIDER_NOT_FOUND') throw error;
      this.logger.warn('Google sign-in asked, but GOOGLE_CLIENT_ID is not set');
      await reply.redirect(`${loginPage}?error=google_unavailable`, 302);
    }
  }
}
