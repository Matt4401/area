import { connectorBaseEnv } from '@area/connector-kit';
import { dbEnv } from '@area/db';
import { z } from 'zod';
import { db } from './db/db.ts';

/**
 * This connector's environment: the base keys (PORT, NODE_ENV, LOG_LEVEL), its
 * database's keys (CONNECTOR_DISCORD_DATABASE_URL, CONNECTOR_DISCORD_DB_*),
 * then its own, listed in this connector's README.
 */
export const env = connectorBaseEnv.extend({
  ...dbEnv(db.envPrefix),
  /** The AREA bot's token (ADR-0006: one bot acts for every user). Never logged. */
  DISCORD_BOT_TOKEN: z.string().trim().min(1),
  /** Where the Discord REST API lives; the retry demo points it at its stub (#284). */
  DISCORD_API_URL: z.url().default('https://discord.com/api/v10'),
  /** Searches GIFs by keyword for `discord.send_gif`. Without it, only links work. Never logged. */
  KLIPY_API_KEY: z.string().trim().min(1).optional(),
});
