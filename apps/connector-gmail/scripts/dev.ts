// Plays the part of `core` for this connector (#278): publishes a poll tick or a reaction job on
// its queue, then prints what the connector sent back to the engine. The scheduler and the engine
// are not needed. Usage and setup: ../README.md#try-it-without-core.
import type { Message } from '@area/contracts';
import { connectorQueue } from '@area/connector-kit';
import { MessagingClient } from '@area/messaging';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { parseArgs } from './args.ts';
import { manifest } from '../src/manifest.ts';

const USAGE = `usage:
  pnpm --filter @area/connector-gmail dev:tick -- --user <user id> [--param label=INBOX] [--trigger <id> --since <time>]
  pnpm --filter @area/connector-gmail dev:job  -- --user <user id> --reaction gmail.send_email \\
        --param to=you@example.com --param subject=Hello --param body=Hi
  pnpm --filter @area/connector-gmail dev:job  -- --user <user id> --reaction gmail.reply_to_email \\
        --param messageId=<id from an event> --param body=Thanks`;

const env = process.env;
const host = '127.0.0.1';
const brokerUrl =
  env.DEV_BROKER_URL ??
  `amqp://area-admin:${encodeURIComponent(env.RABBITMQ_ADMIN_PASSWORD ?? '')}@${host}:${env.RABBITMQ_PORT ?? 5672}/area`;
const databaseUrl =
  env.DEV_DATABASE_URL ??
  `postgres://postgres:${encodeURIComponent(env.POSTGRES_PASSWORD ?? '')}@${host}:${env.POSTGRES_PORT ?? 5432}/connector_gmail`;

const [command, ...rest] = process.argv.slice(2);
if (command !== 'tick' && command !== 'job') {
  console.error(USAGE);
  process.exit(2);
}
/** A job answers once; a tick may find several events, so it gets a short fixed window. */
const WAIT_MS = command === 'job' ? 15_000 : 4_000;
const { flags, params } = parseArgs(rest);
const userId = flags.user;
if (!userId) {
  console.error(`--user is required (the AREA user who connected Gmail)\n${USAGE}`);
  process.exit(2);
}

const envelope = <T extends Message<'poll.tick.v1'> | Message<'reaction.job.v1'>>(m: T) => m;
const now = () => new Date().toISOString();
const firstTick = !flags.trigger;
const triggerId = flags.trigger ?? crypto.randomUUID();
const runId = crypto.randomUUID();
/** Keep it between ticks: a later value than the cursor's starts the trigger over (ADR-0025). */
const enabledAt = flags.since ?? now();

const message =
  command === 'tick'
    ? envelope({
        id: crypto.randomUUID(),
        type: 'poll.tick' as const,
        version: 1 as const,
        occurredAt: now(),
        payload: {
          triggerId,
          userId,
          action: flags.action ?? 'gmail.email_received',
          params,
          enabledAt,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      })
    : envelope({
        id: crypto.randomUUID(),
        type: 'reaction.job' as const,
        version: 1 as const,
        occurredAt: now(),
        payload: {
          runId,
          attempt: 1,
          try: 1,
          nodeId: 'node_1',
          userId,
          reaction: flags.reaction ?? '',
          params,
        },
      });

const client = new MessagingClient(brokerUrl, { requestTimeoutMs: 5000, publishTimeoutMs: 5000 });
const database = drizzle({ connection: { connectionString: databaseUrl, max: 1 } });
try {
  await client.publish(connectorQueue(manifest.name), message);
  console.log(
    command === 'tick'
      ? `poll tick sent for trigger ${triggerId}, enabledAt ${enabledAt}\n(poll from its cursor again with --trigger ${triggerId} --since ${enabledAt})`
      : `reaction job sent for run ${runId}`,
  );

  // What the connector answers goes through its outbox: read it there, the broker needs no read access.
  const wanted = command === 'tick' ? 'event.detected' : 'job.result';
  const key = command === 'tick' ? triggerId : runId;
  const field = command === 'tick' ? 'triggerId' : 'runId';
  const since = new Date(Date.now() - 1000).toISOString();
  const deadline = Date.now() + WAIT_MS;
  const seen: unknown[] = [];
  while (Date.now() < deadline) {
    const { rows } = await database.execute<{ message: unknown }>(
      sql`select message from outbox
          where pattern = ${`${wanted}.v1`} and created_at >= ${since}
            and message->'payload'->>${field} = ${key}
          order by created_at`,
    );
    seen.splice(0, seen.length, ...rows.map((r) => r.message));
    if (command === 'job' && seen.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (seen.length === 0) {
    console.log(
      command === 'job'
        ? `no job.result after ${WAIT_MS / 1000}s: is the connector running, and is the user connected to Gmail?`
        : firstTick
          ? 'no event.detected, as expected: the first poll only records where the mailbox is.\nSend yourself an email, then tick again with the --trigger and --since above.'
          : 'no event.detected: no email arrived in that label since the last tick',
    );
  }
  for (const m of seen) console.log(JSON.stringify(m, null, 2));
  process.exitCode = command === 'job' && seen.length === 0 ? 1 : 0;
} finally {
  await client.onModuleDestroy();
  await database.$client.end();
}
