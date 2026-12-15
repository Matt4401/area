// Against a real PostgreSQL (Testcontainers) with the committed workflow migrations.
import { fileURLToPath } from 'node:url';
import { type WorkflowGraph, workflowGraph } from '@area/contracts';
import { type Db, runMigrations } from '@area/db';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { triggerIdOf, WorkflowReader } from './workflow.reader.ts';
import { WorkflowRepository } from './workflow.repository.ts';
import { workflows } from './workflow.schema.ts';

const IMAGE = 'postgres:18.7-alpine3.24'; // same tag as compose.yaml
const alice = '00000000-0000-4000-8000-00000000000a';
const bob = '00000000-0000-4000-8000-00000000000b';

let pg: StartedPostgreSqlContainer;
let db: Db & { $client: { end(): Promise<void> } };
let repo: WorkflowRepository;

const reaction = (next: string | null) => ({
  kind: 'reaction',
  ref: 'discord.send_message',
  params: { text: '{{ trigger.title }}' },
  next,
});
// trigger -> node_1 (condition) -> node_2..node_5 (four reactions)
const graph: WorkflowGraph = workflowGraph.parse({
  nextNodeId: 6,
  nodes: {
    trigger: { kind: 'trigger', ref: 'github.issue_opened', params: {}, next: 'node_1' },
    node_1: {
      kind: 'condition',
      ref: null,
      params: { join: 'AND', rules: [{ key: 'trigger.title', operator: 'not_null' }] },
      then: 'node_2',
      else: null,
    },
    node_2: reaction('node_3'),
    node_3: reaction('node_4'),
    node_4: reaction('node_5'),
    node_5: reaction(null),
  },
});
const draft = (name = 'w', status: 'draft' | 'valid' = 'valid') => ({
  name,
  status,
  graph,
  layout: {},
});

beforeAll(async () => {
  pg = await new PostgreSqlContainer(IMAGE).start();
  await runMigrations(
    [
      {
        name: 'workflow',
        envPrefix: 'WORKFLOW',
        migrationsFolder: fileURLToPath(new URL('./db/migrations', import.meta.url)),
      },
    ],
    { env: { WORKFLOW_MIGRATION_DATABASE_URL: pg.getConnectionUri() }, log: () => {} },
  );
  db = drizzle({ connection: pg.getConnectionUri() }) as typeof db;
  repo = new WorkflowRepository(db);
});

afterAll(async () => {
  await db?.$client.end();
  await pg?.stop();
});

describe('WorkflowRepository', () => {
  test('a graph with a condition and four reactions round-trips unchanged', async () => {
    const { id, version, enabled } = await repo.create(alice, draft());
    expect(await repo.byId(alice, id)).toMatchObject({ graph, version: 1, enabled: false });
    expect([version, enabled]).toEqual([1, false]);
  });

  test("returns a user's workflows and nothing from another user", async () => {
    const mine = await repo.create(alice, draft('mine'));
    const theirs = await repo.create(bob, draft('theirs'));
    const names = (await repo.list(alice)).map((w) => w.name);
    expect(names).toContain('mine');
    expect(names).not.toContain('theirs');
    expect(await repo.byId(alice, theirs.id)).toBeUndefined();
    expect(await repo.byId(bob, mine.id)).toBeUndefined();
    expect(await repo.replace(alice, theirs.id, 1, draft())).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await repo.setEnabled(alice, theirs.id, true)).toBeUndefined();
    expect(await repo.softDelete(alice, theirs.id)).toBe(false);
    expect(await repo.byId(bob, theirs.id)).toBeDefined();
  });

  test('a list carries no graph', async () => {
    await repo.create(alice, draft());
    for (const row of await repo.list(alice)) {
      expect(row).not.toHaveProperty('graph');
      expect(row).not.toHaveProperty('layout');
    }
  });

  test('a soft-deleted workflow is not returned and is disabled', async () => {
    const { id } = await repo.create(alice, draft('gone'));
    await repo.setEnabled(alice, id, true);
    expect(await repo.softDelete(alice, id)).toBe(true);
    expect(await repo.byId(alice, id)).toBeUndefined();
    expect((await repo.list(alice)).map((w) => w.id)).not.toContain(id);
    expect(await repo.replace(alice, id, 1, draft())).toEqual({ ok: false, reason: 'not_found' });
    expect(await repo.setEnabled(alice, id, true)).toBeUndefined();
    expect(await repo.softDelete(alice, id)).toBe(false);
    const [row] = await db
      .select({ enabled: workflows.enabled })
      .from(workflows)
      .where(eq(workflows.id, id));
    expect(row).toEqual({ enabled: false });
  });

  test('replace checks the version and increments it', async () => {
    const { id } = await repo.create(alice, draft('v1'));
    const done = await repo.replace(alice, id, 1, draft('v2', 'draft'));
    expect(done).toMatchObject({ ok: true, workflow: { name: 'v2', status: 'draft', version: 2 } });
    expect(await repo.replace(alice, id, 1, draft('v3'))).toEqual({ ok: false, reason: 'stale' });
    expect((await repo.byId(alice, id))?.name).toBe('v2');
  });

  test('enabling only applies to the version that was validated', async () => {
    const { id } = await repo.create(alice, draft('race'));
    await repo.replace(alice, id, 1, draft('race', 'draft')); // lands after the read at version 1
    expect(await repo.setEnabled(alice, id, true, { version: 1 })).toBeUndefined();
    expect(await repo.byId(alice, id)).toMatchObject({ enabled: false, status: 'draft' });
  });

  test('the table refuses an enabled draft', async () => {
    const { id } = await repo.create(alice, draft('d', 'draft'));
    await expect(repo.setEnabled(alice, id, true)).rejects.toThrow();
    expect((await repo.byId(alice, id))?.enabled).toBe(false);
  });

  test('counts live workflows only, and enabling can store the valid status', async () => {
    const user = '00000000-0000-4000-8000-0000000000d1';
    const a = await repo.create(user, draft('a', 'draft'));
    await repo.create(user, draft('b'));
    expect(await repo.count(user)).toBe(2);
    expect(await repo.setEnabled(user, a.id, true, { version: 1 })).toMatchObject({
      enabled: true,
      status: 'valid',
    });
    await repo.softDelete(user, a.id);
    expect(await repo.count(user)).toBe(1);
  });

  test('a stored graph that no longer parses fails loudly', async () => {
    const { id } = await repo.create(alice, draft());
    await db.execute(sql`update workflows set graph = '{"nodes":{}}' where id = ${id}`);
    await expect(repo.byId(alice, id)).rejects.toThrow();
  });
});

describe('WorkflowReader.trigger', () => {
  test("resolves a workflow's trigger id to that workflow, enabled or not", async () => {
    const reader = new WorkflowReader(repo);
    const { id } = await repo.create(alice, draft());
    expect(await reader.trigger(triggerIdOf(id))).toEqual({
      workflowId: id,
      userId: alice,
      enabled: false,
      version: 1,
      graph,
    });
    await repo.setEnabled(alice, id, true, { version: 1 });
    expect(await reader.trigger(triggerIdOf(id))).toMatchObject({ workflowId: id, enabled: true });
  });

  test('an unknown trigger id or a deleted workflow resolves to nothing', async () => {
    const reader = new WorkflowReader(repo);
    expect(await reader.trigger(crypto.randomUUID())).toBeUndefined();
    const { id } = await repo.create(alice, draft());
    await repo.softDelete(alice, id);
    expect(await reader.trigger(triggerIdOf(id))).toBeUndefined();
  });
});

describe('enabledAt', () => {
  const user = '00000000-0000-4000-8000-0000000000e1';
  const withTrigger = (params: Record<string, unknown>, next = 'node_1') =>
    workflowGraph.parse({
      ...graph,
      nodes: { ...graph.nodes, trigger: { ...graph.nodes.trigger, params, next } },
    });

  test('is set on enable and cleared on disable and on delete', async () => {
    const { id } = await repo.create(user, draft());
    expect((await repo.byId(user, id))!.enabledAt).toBeNull();
    const enabled = (await repo.setEnabled(user, id, true, { version: 1 }))!;
    expect(enabled.enabledAt).toBeInstanceOf(Date);
    expect((await repo.setEnabled(user, id, false))!.enabledAt).toBeNull();
    await repo.setEnabled(user, id, true, { version: 1 });
    await repo.softDelete(user, id);
    const [row] = await db.select().from(workflows).where(eq(workflows.id, id));
    expect(row).toMatchObject({ enabled: false, enabledAt: null });
  });

  test('re-enabling moves it forward, so the disabled period never fires', async () => {
    const { id } = await repo.create(user, draft());
    const first = (await repo.setEnabled(user, id, true, { version: 1 }))!.enabledAt!;
    await repo.setEnabled(user, id, false);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = (await repo.setEnabled(user, id, true, { version: 1 }))!.enabledAt!;
    expect(again.getTime()).toBeGreaterThan(first.getTime());
  });

  test("moves when a save changes an enabled trigger's parameters, not when the rest changes", async () => {
    const { id } = await repo.create(user, { ...draft(), graph: withTrigger({ repo: 'a/b' }) });
    const enabledAt = (await repo.setEnabled(user, id, true, { version: 1 }))!.enabledAt!;
    await new Promise((resolve) => setTimeout(resolve, 5));

    // Same trigger, keys reordered and a renamed workflow: polling goes on.
    const same = await repo.replace(user, id, 1, {
      ...draft('renamed'),
      graph: withTrigger({ repo: 'a/b' }),
    });
    expect(same.ok && same.workflow.enabledAt).toEqual(enabledAt);

    const moved = await repo.replace(user, id, 2, {
      ...draft(),
      graph: withTrigger({ repo: 'c/d' }),
    });
    expect(moved.ok && moved.workflow.enabledAt!.getTime()).toBeGreaterThan(enabledAt.getTime());
  });

  test('a disabled workflow keeps no enabledAt when saved', async () => {
    const { id } = await repo.create(user, draft());
    const saved = await repo.replace(user, id, 1, { ...draft(), graph: withTrigger({ x: 1 }) });
    expect(saved.ok && saved.workflow.enabledAt).toBeNull();
  });

  test('the table refuses an enabled workflow without enabledAt', async () => {
    const { id } = await repo.create(user, draft());
    await expect(
      db.execute(sql`update workflows set enabled = true where id = ${id}`),
    ).rejects.toThrow();
  });

  test('the reader lists the trigger of every live enabled workflow', async () => {
    const owner = '00000000-0000-4000-8000-0000000000e2';
    const on = await repo.create(owner, { ...draft(), graph: withTrigger({ repo: 'a/b' }) });
    await repo.create(owner, draft('off'));
    const gone = await repo.create(owner, draft('gone'));
    await repo.setEnabled(owner, on.id, true, { version: 1 });
    await repo.setEnabled(owner, gone.id, true, { version: 1 });
    await repo.softDelete(owner, gone.id);

    const mine = (await new WorkflowReader(repo).enabledTriggers()).filter(
      (t) => t.userId === owner,
    );
    expect(mine).toEqual([
      {
        triggerId: triggerIdOf(on.id),
        workflowId: on.id,
        userId: owner,
        action: 'github.issue_opened',
        params: { repo: 'a/b' },
        enabledAt: expect.any(Date),
      },
    ]);
  });
});
