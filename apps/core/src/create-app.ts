import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.ts';
import { API_PREFIX } from '#modules/gateway/http/api-prefix.ts';
import { ProblemDetailsDto } from '#modules/gateway/http/api-problems.decorator.ts';
import { documentGlobalProblems } from '#modules/gateway/http/global-problems.ts';
import { fixNullableUnions } from '#modules/gateway/http/nullable-json.ts';

// Scalar's browser bundle is served by core itself, never from a CDN: a third-party script on
// this origin could read anything the page can, and the docs would break offline (demo, CI).
// The file is copied from the @scalar/api-reference devDependency by `pnpm assets`; the same
// relative path works from src/ (tests) and dist/ (production image).
const SCALAR_BUNDLE = new URL('../assets/scalar.js', import.meta.url);

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    await AppModule.forRoot(),
    // One proxy hop (Traefik): request.ip is the client address Traefik appended to
    // X-Forwarded-For, not Traefik's own, so per-IP rate limits see real clients. A client
    // cannot spoof it: entries it sends itself sit before Traefik's.
    new FastifyAdapter({ trustProxy: (_address, hop) => hop < 1 }),
  );
  app.setGlobalPrefix(API_PREFIX);
  const document = documentGlobalProblems(
    fixNullableUnions(
      cleanupOpenApiDoc(
        SwaggerModule.createDocument(
          app,
          new DocumentBuilder().setTitle('AREA API').setVersion('0.0.0').build(),
          { extraModels: [ProblemDetailsDto] },
        ),
      ),
    ),
  );
  // Raw routes ignore the global prefix: the spec at /api/openapi.json, Scalar's UI at /api/docs.
  app.getHttpAdapter().get(`/${API_PREFIX}/openapi.json`, (_req, reply) => reply.send(document));
  // Content hash in the URL: a new Scalar version gets a new URL, so the bundle can be immutable.
  // Not under /api/docs/: the `app.use` below would intercept it.
  const bundle = readFileSync(SCALAR_BUNDLE);
  const bundleUrl = `/${API_PREFIX}/scalar.${createHash('sha256').update(bundle).digest('hex').slice(0, 12)}.js`;
  app
    .getHttpAdapter()
    .get(bundleUrl, (_req, reply) =>
      reply
        .header('content-type', 'text/javascript; charset=utf-8')
        .header('cache-control', 'public, max-age=31536000, immutable')
        .send(bundle),
    );
  app.use(
    `/${API_PREFIX}/docs`,
    // No default fonts, telemetry or Scalar cloud features: the page makes no request to a third
    // party. showDeveloperTools hides the Share, Generate SDK, Deploy and signup controls, which
    // Scalar shows by default on localhost; the agent ("Ask AI") is disabled separately.
    apiReference({
      withFastify: true,
      content: document,
      cdn: bundleUrl,
      withDefaultFonts: false,
      telemetry: false,
      showDeveloperTools: 'never',
      agent: { disabled: true },
      mcp: { disabled: true },
    }),
  );
  return app;
}
