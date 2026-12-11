import type { FastifyInstance } from 'fastify';
import { toNodeHandler } from 'better-auth/node';
import { AUTH_BASE_PATH, type Auth } from './auth.ts';

/**
 * Mounts Better Auth's HTTP handler on the OAuth callback route only. Every other identity
 * route is a Nest controller calling `auth.api.*`, so it gets our contracts, OpenAPI entry and
 * error format. Raw Fastify route: it bypasses Nest's global prefix, hence the full path.
 */
export function mountOAuthCallback(fastify: FastifyInstance, auth: Auth): void {
  const handle = toNodeHandler(auth);
  fastify.get(`${AUTH_BASE_PATH}/callback/:provider`, async (request, reply) => {
    // Better Auth writes the redirect and Set-Cookie headers on the raw response itself.
    reply.hijack();
    await handle(request.raw, reply.raw);
  });
}
