import { Logger } from '@nestjs/common';
import { PollError, type PollContext } from '@area/connector-kit';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fakeMailbox } from '../fake-mailbox.ts';
import { TEST_TOKEN } from '../test-support.ts';
import { EmailReceived, labelOf } from './email-received.ts';

const context = (over: Partial<PollContext> = {}): PollContext => ({
  triggerId: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
  params: {},
  enabledAt: new Date('2026-12-15T09:00:00Z'),
  cursor: null,
  accessToken: TEST_TOKEN,
  maxEvents: 50,
  ...over,
});

/** Polls like `handlePollTick`: each call starts from the cursor the previous one returned. */
function setup() {
  const mailbox = fakeMailbox();
  const action = new EmailReceived(mailbox.api);
  let cursor: unknown = null;
  const poll = async (over: Partial<PollContext> = {}) => {
    const result = await action.poll(context({ cursor, ...over }));
    cursor = result.cursor;
    return result;
  };
  return { mailbox, poll, cursor: () => cursor };
}

afterEach(() => vi.restoreAllMocks());

describe('gmail.email_received', () => {
  test('the first poll records the current history id and emits nothing', async () => {
    const { mailbox, poll } = setup();
    mailbox.deliver();
    mailbox.deliver();
    const result = await poll();
    expect(result).toEqual({
      events: [],
      cursor: { label: 'INBOX', historyId: String(mailbox.historyId) },
    });
    expect(mailbox.calls.map((c) => c.path)).toEqual(['/profile']);
  });

  test('a new email gives one event with every declared key', async () => {
    const { mailbox, poll } = setup();
    await poll();
    const sent = mailbox.deliver({
      subject: 'Order #42',
      text: "Hello, where's my order?",
      attachment: 'invoice.pdf',
    });
    const { events } = await poll();
    expect(events).toEqual([
      {
        key: `message:${sent.id}`,
        data: {
          subject: 'Order #42',
          from: 'Customer <customer@example.com>',
          to: 'team@example.com',
          snippet: "Hello, where's my order?",
          bodyText: "Hello, where's my order?",
          messageId: sent.id,
          threadId: sent.threadId,
          url: `https://mail.google.com/mail/#all/${sent.id}`,
          receivedAt: new Date(Number(sent.internalDate)).toISOString(),
          hasAttachments: true,
        },
      },
    ]);
  });

  test('the history is read from the cursor, with messageAdded and the label', async () => {
    const { mailbox, poll } = setup();
    await poll({ params: { label: 'Label_7' } });
    const start = mailbox.historyId;
    await poll({ params: { label: 'Label_7' } });
    const history = mailbox.calls.find((c) => c.path === '/history')!;
    expect(Object.fromEntries(history.url.searchParams)).toMatchObject({
      startHistoryId: String(start),
      historyTypes: 'messageAdded',
      labelId: 'Label_7',
    });
  });

  test('a poll with nothing new emits nothing and keeps up with the mailbox', async () => {
    const { mailbox, poll } = setup();
    await poll();
    const result = await poll();
    expect(result.events).toEqual([]);
    expect(result.cursor).toEqual({ label: 'INBOX', historyId: String(mailbox.historyId) });
  });

  test('an email outside the chosen label starts nothing', async () => {
    const { mailbox, poll } = setup();
    await poll({ params: { label: 'Label_7' } });
    mailbox.deliver({ labelIds: ['INBOX'] });
    const tagged = mailbox.deliver({ labelIds: ['INBOX', 'Label_7'] });
    const { events } = await poll({ params: { label: 'Label_7' } });
    expect(events.map((e) => e.key)).toEqual([`message:${tagged.id}`]);
  });

  test('a label change starts over from now', async () => {
    const { mailbox, poll } = setup();
    await poll();
    mailbox.deliver({ labelIds: ['INBOX', 'Label_7'] });
    const result = await poll({ params: { label: 'Label_7' } });
    expect(result.events).toEqual([]);
    expect(result.cursor).toEqual({ label: 'Label_7', historyId: String(mailbox.historyId) });
  });

  test('an expired history id resets the cursor without emitting old emails', async () => {
    const { mailbox, poll } = setup();
    await poll();
    mailbox.deliver();
    mailbox.state.expireBefore = mailbox.historyId + 1;
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const result = await poll();
    expect(result).toEqual({
      events: [],
      cursor: { label: 'INBOX', historyId: String(mailbox.historyId) },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/history expired/));
  });

  test('an email deleted before it is read is skipped', async () => {
    const { mailbox, poll } = setup();
    await poll();
    const gone = mailbox.deliver();
    const kept = mailbox.deliver();
    mailbox.remove(gone.id);
    const { events } = await poll();
    expect(events.map((e) => e.key)).toEqual([`message:${kept.id}`]);
  });

  test('past maxEvents, the rest comes on the next polls, in order and once', async () => {
    const { mailbox, poll } = setup();
    mailbox.state.pageSize = 2;
    await poll();
    const sent = Array.from({ length: 7 }, () => mailbox.deliver());
    const keys: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { events } = await poll({ maxEvents: 3 });
      expect(events.length).toBeLessThanOrEqual(3);
      keys.push(...events.map((e) => e.key));
    }
    expect(keys).toEqual(sent.map((m) => `message:${m.id}`));
  });

  test('a Gmail failure is thrown, so the cursor does not move', async () => {
    const { mailbox, poll } = setup();
    await poll();
    vi.spyOn(mailbox.api, 'request').mockRejectedValueOnce(new Error('boom'));
    await expect(poll()).rejects.toThrow('boom');
  });

  test('without a token it fails before calling Gmail', async () => {
    const { mailbox, poll } = setup();
    await expect(poll({ accessToken: undefined })).rejects.toBeInstanceOf(PollError);
    expect(mailbox.calls).toEqual([]);
  });

  test('nothing of an email reaches the logs', async () => {
    const { mailbox, poll } = setup();
    const logs: unknown[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args) => void logs.push(args));
    }
    await poll();
    mailbox.deliver({ subject: 'Secret plan', text: 'confidential body' });
    await poll();
    mailbox.state.expireBefore = mailbox.historyId + 1;
    await poll();
    expect(JSON.stringify(logs)).not.toMatch(/Secret plan|confidential|@example\.com/);
  });
});

describe('labelOf', () => {
  test('defaults to INBOX and refuses what is not a label id', () => {
    expect(labelOf({})).toBe('INBOX');
    expect(labelOf({ label: '' })).toBe('INBOX');
    expect(labelOf({ label: 'Label_12' })).toBe('Label_12');
    expect(() => labelOf({ label: 'INBOX&q=x' })).toThrow(PollError);
    expect(() => labelOf({ label: 3 })).toThrow(PollError);
  });
});
