// handleReactionJob against a real PostgreSQL migrated with this connector's own migrations.
import { fileURLToPath } from 'node:url';
import {
  createConnectorApp,
  handleReactionJob,
  NodeRunner,
  ReactionError,
  TokenClient,
} from '@area/connector-kit';
import type { Message } from '@area/contracts';
import type { Db } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { connector } from './connector.ts';
import { outbox } from './db/schema.ts';
import { GifSearch } from './gifs/klipy.ts';
import { DiscordReactions } from './reactions/reactions.ts';
import { answer, fakeDiscord, id } from './test-support.ts';

const migrationsFolder = fileURLToPath(new URL('./db/migrations', import.meta.url));
let pg: StartedPostgreSqlContainer;
let db: Db;

beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:18.7-alpine3.24').start();
  const raw = drizzle({ connection: { connectionString: pg.getConnectionUri(), max: 5 } });
  db = raw as Db;
  await migrate(db, { migrationsFolder });
}, 120_000);
afterAll(async () => {
  await (db as unknown as { $client: { end(): Promise<void> } }).$client.end();
  await pg.stop();
});

const job = (over: Partial<Message<'reaction.job.v1'>['payload']> = {}) => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_1',
  userId: 'user_1',
  reaction: 'demo.send',
  params: {},
  ...over,
});
const results = async (runId: string) =>
  (await db.select().from(outbox))
    .map((r) => r.message as Message<'job.result.v1'>)
    .filter((m) => m.payload.runId === runId);

describe('handleReactionJob', () => {
  test('a redelivered completed job sends nothing again and republishes its result', async () => {
    const j = job();
    const run = vi.fn(() => Promise.resolve({ sent: true }));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, j, run);
    expect(run).toHaveBeenCalledOnce();
    const sent = await results(j.runId);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.id).not.toBe(sent[1]!.id);
    expect(sent.map((m) => m.payload)).toEqual([sent[0]!.payload, sent[0]!.payload]);
  });

  test('a restart during a job runs it no second time and reports interrupted', async () => {
    const j = job();
    // The process died inside `run`: no result was stored, the claim stays.
    const crash = new Promise<never>(() => {});
    void handleReactionJob(db, j, () => crash);
    await vi.waitFor(async () => {
      const { rows } = await (
        db as unknown as { $client: { query(q: string): Promise<{ rows: unknown[] }> } }
      ).$client.query(`select 1 from job_results where run_id = '${j.runId}'`);
      expect(rows).toHaveLength(1);
    });
    const run = vi.fn(() => Promise.resolve({}));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, j, run);
    expect(run).not.toHaveBeenCalled();
    const sent = await results(j.runId);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.payload).toMatchObject({
      status: 'failed',
      error: { code: 'interrupted', retryable: false },
    });
  });

  test('a new try of the same job runs again', async () => {
    const j = job();
    const run = vi.fn(() => Promise.reject(Object.assign(new Error(), { status: 503 })));
    await handleReactionJob(db, j, run);
    await handleReactionJob(db, { ...j, try: 2 }, run);
    expect(run).toHaveBeenCalledTimes(2);
    expect((await results(j.runId)).map((m) => m.payload)).toMatchObject([
      { try: 1, error: { retryable: true } },
      { try: 2, error: { retryable: true } },
    ]);
  });

  test('5xx and 429 are retryable, 4xx is not', async () => {
    const outcome = async (status: number) => {
      const j = job();
      await handleReactionJob(db, j, () => Promise.reject(Object.assign(new Error(), { status })));
      return (await results(j.runId))[0]!.payload;
    };
    expect(await outcome(500)).toMatchObject({ error: { retryable: true } });
    expect(await outcome(429)).toMatchObject({ error: { retryable: true } });
    expect(await outcome(404)).toMatchObject({ error: { retryable: false } });
  });

  test('a ReactionError keeps its code', async () => {
    const j = job();
    await handleReactionJob(db, j, () => Promise.reject(new ReactionError('bad_channel', 'no')));
    expect((await results(j.runId))[0]!.payload).toMatchObject({
      error: { code: 'bad_channel', retryable: false },
    });
  });
});

describe('discord.send_message through handleReactionJob', () => {
  test('a redelivered job posts the message once and republishes the same result', async () => {
    const { discord, calls } = fakeDiscord((call) =>
      call.method === 'GET'
        ? answer(200, { id: id(1), guild_id: id(2) })
        : answer(200, { id: id(3), channel_id: id(1) }),
    );
    const reactions = new DiscordReactions(discord, new GifSearch(undefined));
    const j = job({
      reaction: 'discord.send_message',
      params: { channel: id(1), content: 'New bug' },
    });
    await handleReactionJob(db, j, reactions.sendMessage);
    await handleReactionJob(db, j, reactions.sendMessage);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    const sent = await results(j.runId);
    expect(sent.map((m) => m.payload)).toEqual([sent[0]!.payload, sent[0]!.payload]);
    expect(sent[0]!.payload).toMatchObject({ status: 'succeeded', data: { messageId: id(3) } });
  });

  test('a Discord outage gives a retryable failed result with its code', async () => {
    const { discord } = fakeDiscord(() => answer(503));
    const j = job({ reaction: 'discord.send_message', params: { channel: id(1), content: 'x' } });
    await handleReactionJob(
      db,
      j,
      new DiscordReactions(discord, new GifSearch(undefined)).sendMessage,
    );
    expect((await results(j.runId))[0]!.payload).toMatchObject({
      status: 'failed',
      error: { code: 'discord_unavailable', retryable: true },
    });
  });

  test('a debug job reports each Discord call and the outcome, a normal one reports none (#230)', async () => {
    const { discord } = fakeDiscord((call) =>
      call.method === 'GET' ? answer(200, { id: id(1), guild_id: id(2) }) : answer(503),
    );
    const send = new DiscordReactions(discord, new GifSearch(undefined)).sendMessage;
    const params = { channel: id(1), content: 'x' };
    const debug = job({ reaction: 'discord.send_message', params, debug: true });
    const normal = job({ reaction: 'discord.send_message', params });
    await handleReactionJob(db, debug, send);
    await handleReactionJob(db, normal, send);

    const logs = (await results(debug.runId))[0]!.payload.logs!;
    expect(logs[0]).toBe('discord.send_message try 1');
    expect(logs).toContainEqual(
      expect.stringMatching(/^POST [^ ]+\/channels\/\d+\/messages → HTTP 503 in \d+ ms$/),
    );
    expect(logs.at(-1)).toMatch(/^failed in \d+ ms: discord_unavailable, retryable$/);
    expect(logs.join('\n')).not.toMatch(/Bot |authorization/i);
    expect((await results(normal.runId))[0]!.payload).not.toHaveProperty('logs');
  });
});

describe('the whole connector', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("neither a job nor a poll reaches a server the user doesn't manage", async () => {
    // What the other tests left would keep the relay, and so the shutdown, waiting for a broker.
    await db.delete(outbox);
    const calls: { method: string; path: string }[] = [];
    vi.stubGlobal('fetch', async (input: URL, init?: RequestInit) => {
      const { pathname } = new URL(input);
      calls.push({ method: init?.method ?? 'GET', path: pathname });
      // The member of the direct message is in none of the user's servers.
      if (pathname.includes('/members/')) return answer(404);
      return pathname.endsWith('/users/@me/guilds')
        ? answer(200, [{ id: id(9), owner: true }])
        : answer(200, { id: id(1), guild_id: id(2) });
    });
    vi.spyOn(TokenClient.prototype, 'forUser').mockResolvedValue('user-token');
    vi.stubEnv('CONNECTOR_DISCORD_DATABASE_URL', pg.getConnectionUri());
    // Unreachable on purpose: what the connector answers stays in its outbox.
    vi.stubEnv('CONNECTOR_DISCORD_BROKER_URL', 'amqp://connector-discord:pw@127.0.0.1:1/area');
    vi.stubEnv('DISCORD_BOT_TOKEN', 'bot-token');
    vi.stubEnv('LOG_LEVEL', 'fatal');
    const app = await createConnectorApp({ ...connector, config: { ignoreEnvFile: true } });
    await app.init();
    const runner = app.get(NodeRunner);

    for (const { id: reaction } of connector.manifest.reactions) {
      const params = { channel: id(1), messageId: id(3), content: 'x', title: 'x', gif: 'x' };
      const j = job({
        reaction,
        params: reaction === 'discord.send_dm' ? { user: id(5), content: 'x' } : params,
      });
      await runner.react(j);
      expect((await results(j.runId))[0]!.payload, reaction).toMatchObject({
        status: 'failed',
        error: { code: 'server_not_allowed', retryable: false },
      });
    }
    for (const { id: action } of connector.manifest.actions) {
      await runner.poll({
        triggerId: crypto.randomUUID(),
        userId: 'user_1',
        action,
        params:
          action === 'discord.member_joined' ? { server: id(2) } : { channel: id(1), emoji: '✅' },
        enabledAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
    }
    // Only the questions of the check were asked: no message read, none sent.
    expect(calls.filter((c) => c.method !== 'GET' || c.path.endsWith('/messages'))).toEqual([]);
    expect(calls.some((c) => c.path.endsWith(`/guilds/${id(2)}`))).toBe(false);
    await app.close();
  });
});
