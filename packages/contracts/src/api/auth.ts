import { z } from 'zod';

/**
 * `POST /api/auth/google/id-token`: the Google ID token Android's Credential Manager returned,
 * requested with the web client ID as `serverClientId` (ADR-0021).
 */
export const googleIdTokenSignInRequest = z.object({
  idToken: z.string().min(1).max(8192).describe('Google ID token (JWT) from Credential Manager'),
  nonce: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe('Nonce given to Credential Manager; when sent, the token must carry it'),
});
export type GoogleIdTokenSignInRequest = z.infer<typeof googleIdTokenSignInRequest>;

/**
 * `GET /api/auth/google/start`: where the web client goes back after Google. Only a path of the
 * web client: never another origin (`//evil.test`, `/\evil.test`, `https://…`), no open redirect.
 */
export const googleStartQuery = z.object({
  redirect: z
    .string()
    .max(2048)
    .regex(/^\/(?![/\\])[^\s]*$/, 'a path of the web client, starting with a single /')
    .optional()
    .describe('Path of the web client to open once signed in; the home page by default'),
});
export type GoogleStartQuery = z.infer<typeof googleStartQuery>;

/** A session for a client that cannot use cookies (Android): send it as `Authorization: Bearer`. */
export const sessionTokenResponse = z.object({
  token: z.string().describe('Session token, sent as `Authorization: Bearer <token>`'),
});
export type SessionTokenResponse = z.infer<typeof sessionTokenResponse>;

/** Better Auth's default `maxPasswordLength`: longer input is refused before any hashing. */
const PASSWORD_MAX = 128;
/** Better Auth's default `minPasswordLength`. */
const PASSWORD_MIN = 8;

/** Languages of the product (MVP: French and English): mails and clients. */
export const locale = z.enum(['en', 'fr']);
export type Locale = z.infer<typeof locale>;

/** `POST /api/auth/register`: a new local account, unconfirmed until its email is. */
export const registerRequest = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_.]+$/, 'Letters, digits, `_` and `.` only')
    .describe('Unique, case-insensitive. Shown as typed'),
  email: z.email().max(320),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
  locale: locale.describe('Language of the confirmation mail and later mails'),
});
export type RegisterRequest = z.infer<typeof registerRequest>;

/** `POST /api/auth/confirm`: the token from the confirmation mail's link. */
export const confirmRequest = z.object({
  token: z.string().min(1).max(4096),
});
export type ConfirmRequest = z.infer<typeof confirmRequest>;

/** `POST /api/auth/confirm/resend`: a new confirmation mail, if the account needs one. */
export const resendConfirmationRequest = z.object({
  email: z.email().max(320),
});
export type ResendConfirmationRequest = z.infer<typeof resendConfirmationRequest>;

/** `POST /api/auth/login`: email or username, and which client asks (cookie or Bearer). */
export const loginRequest = z.object({
  identifier: z.string().trim().min(1).max(320).describe('Email address or username'),
  password: z.string().min(1).max(PASSWORD_MAX),
  client: z
    .enum(['web', 'mobile'])
    .describe(
      '`web`: session cookie, no token in the body. `mobile`: token in the body, no cookie',
    ),
});
export type LoginRequest = z.infer<typeof loginRequest>;

/** `GET /api/auth/me`: the signed-in user. */
export const currentUserResponse = z.object({
  id: z.uuid(),
  email: z.email(),
  username: z.string().nullable().describe('As the user typed it; matching ignores case'),
  providers: z
    .array(z.string())
    .describe('Ways this user can sign in: `credential` (password), `google`'),
});
export type CurrentUserResponse = z.infer<typeof currentUserResponse>;

export const loginResponse = z.object({
  user: currentUserResponse,
  token: z
    .string()
    .optional()
    .describe('Only for `client: "mobile"`: send it as `Authorization: Bearer <token>`'),
});
export type LoginResponse = z.infer<typeof loginResponse>;
