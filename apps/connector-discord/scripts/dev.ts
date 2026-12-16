// Plays the part of `core` for this connector (#285): publishes a poll tick or a reaction job on
// its queue, then prints what the connector sent back to the engine. The scheduler and the engine
// are not needed. `channels` lists what the bot sees, to find a channel id. Setup and examples:
// ../README.md#try-it-without-core.
import type { Message } from '@area/contracts';
import { connectorQueue } from '@area/connector-kit';
import { MessagingClient } from '@area/messaging';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DiscordApi } from '../src/discord/api.ts';
import { botServers, listChannels } from '../src/discord/channels.ts';
import { manifest } from '../src/manifest.ts';

const USAGE = `usage (from apps/connector-discord, the stack up with compose.dev.yaml):
  pnpm dev:channels
  pnpm dev:tick -- --user <user id> --param channel=<channel id> [--param prefix='!bug'] [--trigger <id>]
  pnpm dev:job  -- --user <user id> --reaction discord.send_message --param channel=<channel id> --param content=Hello
  pnpm dev:job  -- --user <user id> --reaction discord.send_dm --param user=<user id> --param content=Hello`;

/** `--name value` flags and repeatable `--param key=value`. */
function parseArgs(argv: readonly string[]) {
  const flags: Record<string, string> = {};
  const params: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--') continue;
    const value = argv[++i];
    if (!flag?.startsWith('--') || value === undefined) throw new Error(`unexpected: ${flag}`);
    if (flag === '--param') {
      const at = value.indexOf('=');
      if (at < 1) throw new Error(`--param wants key=value, got: ${value}`);
      params[value.slice(0, at)] = value.slice(at + 1);
    } else {
      flags[flag.slice(2)] = value;
    }
  }
  return { flags, params };
}

const env = process.env;
const host = '127.0.0.1';
const [command, ...rest] = process.argv.slice(2);

if (command === 'channels') {
  const token = env.DISCORD_BOT_TOKEN ?? '';
  const api = new DiscordApi(token, env.DEV_DISCORD_API_URL ?? 'https://discord.com/api/v10');
  try {
    for (const { value, label } of await listChannels(api, await botServers(api)))
      console.log(`${value}  ${label}`);
    process.exit(0);
  } catch (err) {
    // `bot_token_invalid`: DISCORD_BOT_TOKEN in the root .env is not the bot's token.
    const { code, message } = err as { code?: string; message?: string };
    console.error(`${code ?? 'error'}: ${message ?? ''}`);
    process.exit(1);
  }
}
if (command !== 'tick' && command !== 'job') {
  console.error(USAGE);
  process.exit(2);
}

let parsed: ReturnType<typeof parseArgs>;
try {
  parsed = parseArgs(rest);
} catch (err) {
  console.error(`${(err as Error).message}\n${USAGE}`);
  process.exit(2);
}
const { flags, params } = parsed;
const brokerUrl =
  env.DEV_BROKER_URL ??
  `amqp://area-admin:${encodeURIComponent(env.RABBITMQ_ADMIN_PASSWORD ?? '')}@${host}:${env.RABBITMQ_PORT ?? 5672}/area`;
const databaseUrl =
  env.DEV_DATABASE_URL ??
  `postgres://postgres:${encodeURIComponent(env.POSTGRES_PASSWORD ?? '')}@${host}:${env.POSTGRES_PORT ?? 5432}/connector_discord`;

/** A job answers once; a tick may find several events, so it gets a short fixed window. */
const WAIT_MS = command === 'job' ? 15_000 : 4_000;
// The AREA user who connected Discord: the connector only reaches the servers they manage.
const userId = flags.user;
if (!userId) {
  console.error(`--user is required\n${USAGE}`);
  process.exit(2);
}
const triggerId = flags.trigger ?? crypto.randomUUID();
const runId = crypto.randomUUID();
const now = () => new Date().toISOString();

const database = drizzle({ connection: { connectionString: databaseUrl, max: 1 } });
/**
 * A reused trigger keeps the `enabledAt` the kit stored for it: a newer one would reset its cursor
 * (ADR-0025). A new trigger is enabled now, so only messages posted from now on fire.
 */
async function enabledAtOf(trigger: string): Promise<Date> {
  if (!flags.trigger) return new Date();
  const { rows } = await database.execute<{ enabled_at: string }>(
    sql`select enabled_at from trigger_cursors where trigger_id = ${trigger}`,
  );
  return rows[0] ? new Date(rows[0].enabled_at) : new Date();
}
const enabledAt = command === 'tick' ? await enabledAtOf(triggerId) : new Date();

const message: Message<'poll.tick.v1'> | Message<'reaction.job.v1'> =
  command === 'tick'
    ? {
        id: crypto.randomUUID(),
        type: 'poll.tick',
        version: 1,
        occurredAt: now(),
        payload: {
          triggerId,
          userId,
          action: flags.action ?? 'discord.message_posted',
          params,
          enabledAt: enabledAt.toISOString(),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      }
    : {
        id: crypto.randomUUID(),
        type: 'reaction.job',
        version: 1,
        occurredAt: now(),
        payload: {
          runId,
          attempt: 1,
          try: 1,
          nodeId: 'node_1',
          userId,
          reaction: flags.reaction ?? 'discord.send_message',
          params,
        },
      };

const client = new MessagingClient(brokerUrl, { requestTimeoutMs: 5000, publishTimeoutMs: 5000 });
try {
  await client.publish(connectorQueue(manifest.name), message);
  console.log(
    command === 'tick'
      ? `poll tick sent for trigger ${triggerId} (reuse it with --trigger ${triggerId} to poll from its cursor)`
      : `reaction job sent for run ${runId}`,
  );

  // What the connector answers goes through its outbox: read it there, the broker needs no read access.
  const wanted = command === 'tick' ? 'event.detected.v1' : 'job.result.v1';
  const field = command === 'tick' ? 'triggerId' : 'runId';
  const key = command === 'tick' ? triggerId : runId;
  const since = new Date(Date.now() - 1000).toISOString();
  const deadline = Date.now() + WAIT_MS;
  let seen: unknown[] = [];
  while (Date.now() < deadline) {
    const { rows } = await database.execute<{ message: unknown }>(
      sql`select message from outbox
          where pattern = ${wanted} and created_at >= ${since}
            and message->'payload'->>${field} = ${key}
          order by created_at`,
    );
    seen = rows.map((r) => r.message);
    if (command === 'job' && seen.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (seen.length === 0) {
    console.log(
      command === 'tick'
        ? 'no event.detected: nothing posted since the last tick of this trigger (or since it was enabled)'
        : `no job.result after ${WAIT_MS / 1000}s: is the connector running?`,
    );
  }
  for (const m of seen) console.log(JSON.stringify(m, null, 2));
  process.exitCode = command === 'job' && seen.length === 0 ? 1 : 0;
} finally {
  await client.onModuleDestroy();
  await database.$client.end();
}
