/**
 * Public prefix of the HTTP API: Traefik forwards it untouched (ADR-0012). Nest controllers get it
 * through `setGlobalPrefix`; raw Fastify routes and Better Auth's base path build on it.
 *
 * Its own file, not `create-app.ts`: modules importing it from there would close an import cycle
 * through `AppModule`.
 */
export const API_PREFIX = 'api';
