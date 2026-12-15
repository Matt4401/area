import { ReactionError } from '@area/connector-kit';
import { MAX_PARAM_OPTIONS } from '@area/contracts';
import { describe, expect, test } from 'vitest';
import { manifest } from './manifest.ts';
import { LabelOptions, listLabels } from './options.ts';
import { answer, fakeGmail, TEST_TOKEN } from './test-support.ts';

const withLabels = (labels: unknown[]) => fakeGmail(() => answer(200, { labels }));

describe('the label picker of gmail.email_received', () => {
  test('is a dynamic, optional select', () => {
    expect(manifest.actions[0]!.params[0]).toMatchObject({
      key: 'label',
      type: 'select',
      source: 'dynamic',
      required: false,
    });
  });

  test('lists INBOX first, the system labels, then the user labels by name', async () => {
    const { api, calls } = withLabels([
      { id: 'Label_2', name: 'Suppliers', type: 'user' },
      { id: 'SENT', name: 'SENT', type: 'system' },
      { id: 'Label_1', name: 'Customers', type: 'user' },
      { id: 'INBOX', name: 'INBOX', type: 'system' },
      { id: 'CATEGORY_SOCIAL', name: 'CATEGORY_SOCIAL', type: 'system' },
    ]);
    expect(await listLabels(TEST_TOKEN, api)).toEqual([
      { value: 'INBOX', label: 'Inbox' },
      { value: 'SENT', label: 'Sent' },
      { value: 'CATEGORY_SOCIAL', label: 'Category: Social' },
      { value: 'Label_1', label: 'Customers' },
      { value: 'Label_2', label: 'Suppliers' },
    ]);
    expect(calls.map((c) => c.path)).toEqual(['/labels']);
  });

  test('leaves out drafts, chats and ids a trigger could not use', async () => {
    const { api } = withLabels([
      { id: 'DRAFT', name: 'DRAFT', type: 'system' },
      { id: 'CHAT', name: 'CHAT', type: 'system' },
      { id: 'bad id', name: 'Odd', type: 'user' },
      { id: 'Label_3', name: '', type: 'user' },
      { id: 'INBOX', name: 'INBOX', type: 'system' },
    ]);
    expect((await listLabels(TEST_TOKEN, api)).map((o) => o.value)).toEqual(['INBOX']);
  });

  test(`is capped at ${MAX_PARAM_OPTIONS} entries, with long names cut`, async () => {
    const many = Array.from({ length: MAX_PARAM_OPTIONS + 5 }, (_, i) => ({
      id: `Label_${i}`,
      name: `${'x'.repeat(300)}${i}`,
      type: 'user',
    }));
    const options = await listLabels(TEST_TOKEN, withLabels(many).api);
    expect(options).toHaveLength(MAX_PARAM_OPTIONS);
    expect(options.every((o) => o.label.length <= 200)).toBe(true);
  });

  test('a mailbox with no labels gives an empty list', async () => {
    expect(await listLabels(TEST_TOKEN, fakeGmail(() => answer(200, {})).api)).toEqual([]);
  });

  test('without a token it refuses with token_not_connected, without calling Gmail', async () => {
    const { api, calls } = withLabels([]);
    const provider = new LabelOptions(api);
    await expect(provider.emailReceived({ userId: 'u', token: null, values: {} })).rejects.toEqual(
      expect.objectContaining({ code: 'token_not_connected' }),
    );
    await expect(
      provider.emailReceived({ userId: 'u', token: null, values: {} }),
    ).rejects.toBeInstanceOf(ReactionError);
    expect(calls).toEqual([]);
  });
});
