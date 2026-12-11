import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { ConfigService, type TypedConfigService } from '@area/config';
import { CORE_QUEUES, consumeQueues } from '@area/messaging';
import { CORE_MODULES } from './app.module.ts';
import { createApp } from './create-app.ts';
import type { coreEnv } from './env.ts';

const app = await createApp();
const logger = new Logger('core');
const registered = new Set([...app.get(ModulesContainer).values()].map((m) => m.metatype));
for (const module of CORE_MODULES) {
  if (registered.has(module)) logger.log(`module registered: ${module.name}`);
}
const config = app.get<TypedConfigService<typeof coreEnv>>(ConfigService);
await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');

// HTTP first: /api/health answers `degraded` until the broker is reachable.
// One consumer per module queue (ADR-0008).
consumeQueues(
  app,
  'CORE',
  Object.values(CORE_QUEUES).map((queue) => ({ queue })),
);
await app.startAllMicroservices();
logger.log(`consuming ${Object.values(CORE_QUEUES).join(', ')}`);
