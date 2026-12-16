import { connectorBaseEnv } from '@area/connector-kit';
import { dbEnv } from '@area/db';
import { z } from 'zod';
import { db } from './db/db.ts';

/**
 * This connector's environment: the base keys (PORT, NODE_ENV, LOG_LEVEL), its
 * database's keys (CONNECTOR_GITHUB_DATABASE_URL, CONNECTOR_GITHUB_DB_*),
 * then its own. Add keys with zod, e.g. `API_TOKEN: z.string().min(1)`, and
 * list them in this connector's README.
 */
export const env = connectorBaseEnv.extend({
  ...dbEnv(db.envPrefix),
  /** Where the GitHub REST API lives; only tests and local fakes change it. */
  GITHUB_API_URL: z.url().optional(),
});
