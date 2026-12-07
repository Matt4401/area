import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.ts';

/** Public prefix of the HTTP API: Traefik forwards it untouched (ADR-0012). */
export const API_PREFIX = 'api';

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    await AppModule.forRoot(),
    new FastifyAdapter(),
  );
  app.setGlobalPrefix(API_PREFIX);
  return app;
}
