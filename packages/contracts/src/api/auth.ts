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
