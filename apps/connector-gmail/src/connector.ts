import type { ConnectorOptions } from '@area/connector-kit';
import { db } from './db/db.ts';
import { env } from './env.ts';
import { JobsModule } from './jobs.consumer.ts';
import { manifest } from './manifest.ts';

/** Everything `connector-kit` needs to run this connector. */
export const connector = { manifest, env, db, imports: [JobsModule] } satisfies ConnectorOptions;
