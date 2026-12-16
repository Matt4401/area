import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { type MessagePattern, messages, parseMessage } from './index.js';

const uuid = () => crypto.randomUUID();
const wrap = (pattern: MessagePattern, payload: unknown) => {
  const [, type, version] = /^(.+)\.v(\d+)$/.exec(pattern)!;
  return {
    id: uuid(),
    type,
    version: Number(version),
    occurredAt: new Date().toISOString(),
    payload,
  };
};

// One valid payload per pattern; the test below fails if a pattern has none.
const samples: Record<MessagePattern, unknown[]> = {
  'manifest.v1': [
    {
      schemaVersion: 1,
      name: 'github',
      version: '1.0.0',
      displayName: { en: 'GitHub' },
      description: { en: 'Issues and pull requests' },
      color: '#24292f',
      auth: {
        type: 'oauth2',
        scopes: ['repo'],
        authorizationUrl: 'https://github.com/login/oauth/authorize',
        tokenUrl: 'https://github.com/login/oauth/access_token',
      },
      actions: [
        {
          id: 'github.issue_opened',
          label: { en: 'Issue opened' },
          description: { en: 'A new issue is opened' },
          pollIntervalSeconds: 60,
          params: [{ key: 'repo', type: 'string', label: { en: 'Repository' } }],
          outputs: [{ key: 'title', type: 'string', label: { en: 'Title' } }],
        },
      ],
      reactions: [],
    },
  ],
  'connector.heartbeat.v1': [{ name: 'github', version: '1.0.0' }],
  'poll.tick.v1': [
    {
      triggerId: uuid(),
      userId: uuid(),
      action: 'github.issue_opened',
      params: { repo: 'a/b' },
      enabledAt: '2026-12-15T10:00:00.000Z',
      expiresAt: '2026-12-15T10:01:00.000Z',
    },
  ],
  'event.detected.v1': [
    { triggerId: uuid(), eventKey: 'issue:42', data: { title: 'Bug', labels: ['bug'], n: 42 } },
  ],
  'reaction.job.v1': [
    {
      runId: uuid(),
      attempt: 1,
      try: 1,
      nodeId: 'node_3',
      userId: uuid(),
      reaction: 'discord.send_message',
      params: { channel: 'bugs', text: '{{ not evaluated }}' },
    },
    {
      runId: uuid(),
      attempt: 2,
      try: 1,
      nodeId: 'node_3',
      userId: uuid(),
      reaction: 'discord.send_message',
      params: {},
      debug: true,
    },
  ],
  'job.result.v1': [
    {
      runId: uuid(),
      attempt: 1,
      try: 1,
      nodeId: 'node_3',
      startedAt: '2026-12-15T10:00:00.000Z',
      durationMs: 120,
      status: 'succeeded',
      data: { messageId: '1' },
    },
    {
      runId: uuid(),
      attempt: 2,
      try: 3,
      nodeId: 'node_3',
      startedAt: '2026-12-15T10:00:00.000Z',
      durationMs: 120,
      status: 'failed',
      error: { code: 'rate_limited', message: 'Discord said 429', retryable: true },
      logs: ['POST discord.com/api/v10/channels/1/messages → HTTP 429'],
    },
  ],
  'token.request.v1': [{ userId: uuid(), service: 'github' }],
  'token.reply.v1': [
    { status: 'ok', accessToken: 'gho_x', expiresAt: new Date().toISOString() },
    { status: 'error', code: 'not_connected' },
  ],
  'options.request.v1': [
    { userId: uuid(), node: 'github.issue_opened', param: 'repo', values: {} },
    { userId: uuid(), node: 'discord.message_posted', param: 'channel', values: { guild: '42' } },
  ],
  'options.reply.v1': [
    { status: 'ok', options: [{ value: 'octo/hello', label: 'octo/hello' }] },
    { status: 'ok', options: [] },
    { status: 'error', code: 'not_connected' },
  ],
  'credential.rejected.v1': [{ userId: uuid(), service: 'github' }],
};

describe.each(Object.keys(messages) as MessagePattern[])('%s', (pattern) => {
  test('a valid message parses', () => {
    expect(samples[pattern].length).toBeGreaterThan(0);
    for (const payload of samples[pattern]) {
      const raw = wrap(pattern, payload);
      expect(parseMessage(pattern, raw)).toEqual({ ok: true, message: raw });
    }
  });

  test('a missing payload field is rejected', () => {
    const payload = { ...(samples[pattern][0] as object) };
    delete (payload as Record<string, unknown>)[Object.keys(payload)[0]!];
    expect(parseMessage(pattern, wrap(pattern, payload)).ok).toBe(false);
  });

  test('an unknown field is rejected, in the payload and in the envelope', () => {
    const payload = { ...(samples[pattern][0] as object), sneaky: 'x' };
    expect(parseMessage(pattern, wrap(pattern, payload)).ok).toBe(false);
    expect(parseMessage(pattern, { ...wrap(pattern, samples[pattern][0]), extra: 1 }).ok).toBe(
      false,
    );
  });

  test('another version under this pattern is rejected', () => {
    const raw = { ...wrap(pattern, samples[pattern][0]), version: 2 };
    expect(parseMessage(pattern, raw)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});

test('an unknown pattern is reported as such', () => {
  expect(parseMessage('reaction.job.v2', wrap('reaction.job.v1', {}))).toEqual({
    ok: false,
    reason: 'unknown_pattern',
  });
});

test('a poll tick carries when its trigger was enabled and when it expires', () => {
  for (const field of ['enabledAt', 'expiresAt']) {
    const payload = { ...(samples['poll.tick.v1'][0] as Record<string, unknown>) };
    payload[field] = 'yesterday';
    expect(parseMessage('poll.tick.v1', wrap('poll.tick.v1', payload)).ok).toBe(false);
  }
});

test('a message of one flow does not pass as another', () => {
  const tick = wrap('poll.tick.v1', samples['poll.tick.v1'][0]);
  expect(parseMessage('reaction.job.v1', tick).ok).toBe(false);
});

test('a job or result without `attempt` or `try` is rejected', () => {
  for (const pattern of ['reaction.job.v1', 'job.result.v1'] as const) {
    for (const field of ['attempt', 'try']) {
      const payload = { ...(samples[pattern][0] as Record<string, unknown>) };
      delete payload[field];
      expect(parseMessage(pattern, wrap(pattern, payload)).ok).toBe(false);
    }
  }
});

test('a job result without `startedAt` or `durationMs` is rejected', () => {
  for (const field of ['startedAt', 'durationMs']) {
    const payload = { ...(samples['job.result.v1'][0] as Record<string, unknown>) };
    delete payload[field];
    expect(parseMessage('job.result.v1', wrap('job.result.v1', payload)).ok).toBe(false);
  }
});

test('a failed job carries no stack trace beyond a short message', () => {
  const failed = wrap('job.result.v1', {
    runId: uuid(),
    attempt: 1,
    try: 1,
    nodeId: 'node_1',
    startedAt: '2026-12-15T10:00:00.000Z',
    durationMs: 5,
    status: 'failed',
    error: { code: 'boom', message: 'x'.repeat(501), retryable: false },
  });
  expect(parseMessage('job.result.v1', failed).ok).toBe(false);
});

// ADR-0008: no access token in any persisted message. Only the RPC reply,
// which is never stored, may hold one.
test('no schema but the token reply has a field meant for a secret', () => {
  const secretLike = /token|secret|password|credential/i;
  const fields = (schema: unknown): string[] => {
    if (typeof schema !== 'object' || schema === null) return [];
    return Object.entries(schema).flatMap(([key, value]) => [
      ...(key === 'properties' && value && typeof value === 'object' ? Object.keys(value) : []),
      ...fields(value),
    ]);
  };
  for (const [pattern, schema] of Object.entries(messages)) {
    const names = fields(z.toJSONSchema(schema));
    // Endpoint URLs (the manifest's OAuth2 `tokenUrl`) name a place, not a secret.
    const secrets = names.filter((name) => secretLike.test(name) && !name.endsWith('Url'));
    expect({ pattern, secrets }).toEqual({
      pattern,
      secrets: pattern === 'token.reply.v1' ? ['accessToken'] : [],
    });
  }
});

test('a job result carries at most 50 debug lines of at most 500 characters', () => {
  const failed = samples['job.result.v1'][1] as Record<string, unknown>;
  for (const logs of [Array.from({ length: 51 }, () => 'x'), ['x'.repeat(501)]])
    expect(parseMessage('job.result.v1', wrap('job.result.v1', { ...failed, logs })).ok).toBe(
      false,
    );
});
