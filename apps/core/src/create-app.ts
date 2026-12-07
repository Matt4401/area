import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.ts';

/** Public prefix of the HTTP API: Traefik forwards it untouched (ADR-0012). */
export const API_PREFIX = 'api';

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    await AppModule.forRoot(),
    new FastifyAdapter(),
  );
  app.setGlobalPrefix(API_PREFIX);
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('AREA API').setVersion('0.0.0').build(),
  );
  // `useGlobalPrefix`: the spec at /api/openapi.json and the UI at /api/docs.
  SwaggerModule.setup('docs', app, cleanupOpenApiDoc(document), {
    useGlobalPrefix: true,
    jsonDocumentUrl: 'openapi.json',
  });
  return app;
}
