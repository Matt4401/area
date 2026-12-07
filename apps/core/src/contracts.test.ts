import { expect, test } from 'vitest';
import { type PingMessage, pingMessage } from '@area/contracts';

test('core side parses a contract message', () => {
  const msg: PingMessage = {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    sentAt: new Date().toISOString(),
  };
  expect(pingMessage.parse(msg)).toEqual(msg);
});
