/** Who made the request. The only thing modules and services know about authentication. */
export interface Principal {
  readonly userId: string;
}

/** Request headers as Node and Fastify expose them (lower-cased names). */
export type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>;

/**
 * Port: turns the credentials of a request (session cookie, `Authorization` header) into a
 * {@link Principal}, or `null` when they are missing, invalid, expired or revoked.
 *
 * Adapters: in-process in `core` (identity, through Better Auth), JWT checked against
 * identity's JWKS once identity is its own service (ADR-0019). It receives headers only, so an
 * adapter never depends on the HTTP framework.
 */
export interface Authenticator {
  authenticate(headers: RequestHeaders): Promise<Principal | null>;
}

/** Injection token of the {@link Authenticator} the guard calls. */
export const AUTHENTICATOR = Symbol('AUTHENTICATOR');
