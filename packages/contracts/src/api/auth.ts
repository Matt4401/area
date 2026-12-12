import { z } from 'zod';

/**
 * `POST /api/auth/google/id-token`: the Google ID token Android's Credential Manager returned,
 * requested with the web client ID as `serverClientId` (ADR-0019).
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

/** A session for a client that cannot use cookies (Android): send it as `Authorization: Bearer`. */
export const sessionTokenResponse = z.object({
  token: z.string().describe('Session token, sent as `Authorization: Bearer <token>`'),
});
export type SessionTokenResponse = z.infer<typeof sessionTokenResponse>;

/** Better Auth's default `maxPasswordLength`: longer input is refused before any hashing. */
const PASSWORD_MAX = 128;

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
