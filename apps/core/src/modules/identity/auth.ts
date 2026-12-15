// Better Auth is used as a library: our controllers call `auth.api.*`, and only the OAuth
// callback route reaches its HTTP handler (see auth-callback.ts and the authentication ADR).
import type { Db } from '@area/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins/bearer';
import { jwt } from 'better-auth/plugins/jwt';
import { username } from 'better-auth/plugins/username';
import { API_PREFIX } from '#modules/gateway/http/api-prefix.ts';
import * as schema from './identity.schema.ts';

/** Public path of every identity route; the module owns it entirely (ADR-0006 extraction). */
export const AUTH_BASE_PATH = `/${API_PREFIX}/auth`;
/** The web client's login page: it shows an OAuth sign-in failure from its `error` query. */
export const WEB_LOGIN_PATH = '/login';
/** Confirmation links stay valid 24 h. */
export const EMAIL_VERIFICATION_TTL_S = 24 * 60 * 60;

export interface GoogleOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly verifyIdToken?: (token: string, nonce?: string) => Promise<boolean>;
}

export interface AuthOptions {
  readonly db: Db;
  readonly secret: string;
  /** Public origin of the API, e.g. `http://localhost`. */
  readonly baseUrl: string;
  /** Origin of the web client, the only trusted origin for cookie requests. */
  readonly webOrigin: string;
  readonly google?: GoogleOptions;
  /** `locale`: the user's stored language (the `locale` additional field). */
  readonly sendVerificationEmail: (data: {
    email: string;
    token: string;
    locale?: string;
  }) => Promise<void>;
}

export function createAuth(options: AuthOptions) {
  const { db, secret, baseUrl, webOrigin, google, sendVerificationEmail } = options;
  return betterAuth({
    appName: 'AREA',
    baseURL: baseUrl,
    basePath: AUTH_BASE_PATH,
    secret,
    trustedOrigins: [webOrigin],
    // A callback that fails before its state is read (forged or expired `state`) goes to the
    // web client's login page with `?error=<code>`, not to Better Auth's unmounted error page.
    onAPIError: { errorURL: `${webOrigin}${WEB_LOGIN_PATH}` },
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    telemetry: { enabled: false },
    advanced: {
      database: { generateId: 'uuid' },
      useSecureCookies: baseUrl.startsWith('https://'),
      // Lax, not Strict: the OAuth callbacks from google.com (and github.com, #28) are
      // top-level cross-site navigations and must carry the session cookie.
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
    },
    user: {
      additionalFields: {
        // Set by the register endpoint, read when sending mail. Validated by the contract first.
        locale: { type: 'string', required: false, defaultValue: 'en', input: true },
      },
    },
    emailAndPassword: { enabled: true, requireEmailVerification: true },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: EMAIL_VERIFICATION_TTL_S,
      sendVerificationEmail: ({ user, token }) =>
        sendVerificationEmail({
          email: user.email,
          token,
          locale: (user as { locale?: string }).locale,
        }),
    },
    account: {
      // Google tokens are never needed (identity only), but Better Auth stores them: encrypt.
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        // No trusted provider: Google links only when its email_verified claim is true and the
        // local account is confirmed (Better Auth's requireLocalEmailVerified default).
        trustedProviders: [],
      },
    },
    socialProviders: google
      ? {
          google: {
            clientId: google.clientId,
            clientSecret: google.clientSecret,
            ...(google.verifyIdToken ? { verifyIdToken: google.verifyIdToken } : {}),
          },
        }
      : {},
    plugins: [
      username(),
      // Only signed tokens (`token.HMAC(token, secret)`, the value sent in `set-auth-token`).
      // The database stores the raw token: without this, a leaked row would work as a Bearer
      // token; with it, a leak is useless without BETTER_AUTH_SECRET, which lives in env only.
      bearer({ requireSignature: true }),
      jwt(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
