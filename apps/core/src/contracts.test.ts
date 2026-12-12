import { expect, test } from 'vitest';
import { type Message, parseMessage } from '@area/contracts';

test('core side parses a contract message', () => {
  const msg: Message<'token.request.v1'> = {
    id: crypto.randomUUID(),
    type: 'token.request',
    version: 1,
    occurredAt: new Date().toISOString(),
    payload: { userId: crypto.randomUUID(), service: 'github' },
  };
  expect(parseMessage('token.request.v1', msg)).toEqual({ ok: true, message: msg });
});
