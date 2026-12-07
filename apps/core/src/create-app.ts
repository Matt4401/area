import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.ts';

/** Public prefix of the HTTP API: Traefik forwards it untouched (ADR-0012). */
export const API_PREFIX = 'api';

// Scalar's browser bundle comes from jsDelivr: pinned, so a new release cannot change the page.
const SCALAR_CDN = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.87.0';

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    await AppModule.forRoot(),
    new FastifyAdapter(),
  );
  app.setGlobalPrefix(API_PREFIX);
  const document = cleanupOpenApiDoc(
    SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('AREA API').setVersion('0.0.0').build(),
    ),
  );
  // Raw routes ignore the global prefix: the spec at /api/openapi.json, Scalar's UI at /api/docs.
  app.getHttpAdapter().get(`/${API_PREFIX}/openapi.json`, (_req, reply) => reply.send(document));
  app.use(
    `/${API_PREFIX}/docs`,
    apiReference({ withFastify: true, content: document, cdn: SCALAR_CDN }),
  );
  return app;
}
