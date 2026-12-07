import { expect, test } from 'vitest';
import { aboutJson, healthResponse, pingMessage } from './index.js';

test('a sample message validates', () => {
  const msg = { schemaVersion: 1, id: crypto.randomUUID(), sentAt: new Date().toISOString() };
  expect(pingMessage.parse(msg)).toEqual(msg);
});

test('bad payloads are rejected', () => {
  expect(pingMessage.safeParse({ id: 'nope' }).success).toBe(false);
  expect(
    pingMessage.safeParse({
      schemaVersion: 2,
      id: crypto.randomUUID(),
      sentAt: new Date().toISOString(),
    }).success,
  ).toBe(false);
  expect(healthResponse.safeParse({ status: 'down' }).success).toBe(false);
  expect(aboutJson.safeParse({ schemaVersion: 1 }).success).toBe(false);
});

test('every message schema carries a schemaVersion', async () => {
  const messages = Object.values(await import('./messages/index.js'));
  expect(messages.length).toBeGreaterThan(0);
  for (const schema of messages) expect(schema.shape).toHaveProperty('schemaVersion');
});
