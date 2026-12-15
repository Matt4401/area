// The Gmail REActions through handleReactionJob (ADR-0024), against a real PostgreSQL migrated
// with this connector's own migrations and a fake Gmail API.
import { fileURLToPath } from 'node:url';
import { handleReactionJob } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { outbox } from './db/schema.ts';
import { GmailReactions } from './reactions/reactions.ts';
import { answer, fakeGmail } from './test-support.ts';

const migrationsFolder = fileURLToPath(new URL('./db/migrations', import.meta.url));
let pg: StartedPostgreSqlContainer;
let db: Db;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  db = drizzle({ connection: { connectionString: pg.getConnectionUri(), max: 5 } }) as Db;
  await migrate(db, { migrationsFolder });
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg.stop();
});

const job = (): Message<'reaction.job.v1'>['payload'] => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_1',
  userId: '00000000-0000-4000-8000-000000000002',
  reaction: 'gmail.send_email',
  params: { to: 'a@example.com', subject: 'Hi', body: 'Thanks' },
});
const results = async (runId: string) =>
  (await db.select().from(outbox))
    .map((row) => row.message as Message<'job.result.v1'>)
    .filter((m) => m.type === 'job.result' && m.payload.runId === runId)
    .map((m) => m.payload);

describe('gmail.send_email through handleReactionJob', () => {
  test('a redelivered job does not call Gmail a second time', async () => {
    const { gmail, calls } = fakeGmail(() => answer(200, { id: 'sent1', threadId: 't1' }));
    const reactions = new GmailReactions(gmail);
    const j = job();
    await handleReactionJob(db, j, reactions.sendEmail);
    await handleReactionJob(db, j, reactions.sendEmail);
    expect(calls.filter((c) => c.path === '/messages/send')).toHaveLength(1);
    const sent = await results(j.runId);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      status: 'succeeded',
      data: { messageId: 'sent1', threadId: 't1' },
      attempt: 1,
      try: 1,
    });
  });

  test('a 429 gives a retryable failed result, a 404 a final one', async () => {
    for (const [status, retryable] of [
      [429, true],
      [404, false],
    ] as const) {
      const { gmail } = fakeGmail(() => answer(status));
      const j = job();
      await handleReactionJob(db, j, new GmailReactions(gmail).sendEmail);
      const [result] = await results(j.runId);
      expect(result).toMatchObject({ status: 'failed', error: { retryable } });
    }
  });
});
