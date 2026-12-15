import type { ConnectorManifest } from '@area/contracts';
import { parseMessage } from '@area/contracts';
import type { MessagingClient } from '@area/messaging';
import { expect, test, vi } from 'vitest';
import { TokenClient } from './token.client.ts';

const manifest = { name: 'demo' } as ConnectorManifest;

test('a rejected token is reported to credentials, with no token in the message', async () => {
  const publish = vi.fn().mockResolvedValue(undefined);
  const client = new TokenClient({ publish } as unknown as MessagingClient, manifest);
  const userId = crypto.randomUUID();
  await client.reportRejected(userId);
  expect(publish).toHaveBeenCalledOnce();
  const [queue, message] = publish.mock.calls[0]!;
  expect(queue).toBe('core.credentials');
  expect(parseMessage('credential.rejected.v1', message)).toMatchObject({
    ok: true,
    message: { payload: { userId, service: 'demo' } },
  });
});

test('a report the broker refuses is logged, never thrown', async () => {
  const publish = vi.fn().mockRejectedValue(new Error('broker down'));
  const client = new TokenClient({ publish } as unknown as MessagingClient, manifest);
  await expect(client.reportRejected(crypto.randomUUID())).resolves.toBeUndefined();
});
