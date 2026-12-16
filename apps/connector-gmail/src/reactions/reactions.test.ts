import { classifyError } from '@area/connector-kit';
import type { Message } from '@area/contracts';
import { describe, expect, test } from 'vitest';
import { manifest } from '../manifest.ts';
import { answer, type Call, fakeGmail, googleError, parseRaw } from '../test-support.ts';
import { GmailReactions, replySubject } from './reactions.ts';

const job = (
  reaction: string,
  params: Record<string, unknown>,
): Message<'reaction.job.v1'>['payload'] => ({
  runId: crypto.randomUUID(),
  attempt: 1,
  try: 1,
  nodeId: 'node_1',
  userId: '00000000-0000-4000-8000-000000000002',
  reaction,
  params: params as Message<'reaction.job.v1'>['payload']['params'],
});

const original = {
  id: 'orig1',
  threadId: 'thread1',
  payload: {
    headers: [
      { name: 'Subject', value: 'Where is my order?' },
      { name: 'From', value: 'Customer <customer@example.com>' },
      { name: 'Message-ID', value: '<2@mail.example.com>' },
      { name: 'References', value: '<1@mail.example.com>' },
    ],
  },
};

/** A Gmail that knows `original` and sends anything, answering with a new id. */
const gmailWith = (respond?: (call: Call) => Response | undefined) =>
  fakeGmail((call) => {
    const custom = respond?.(call);
    if (custom) return custom;
    if (call.path === '/messages/orig1') return answer(200, original);
    if (call.path === '/messages/send') {
      const threadId = (call.body as { threadId?: string }).threadId ?? 'newthread';
      return answer(200, { id: 'sent1', threadId });
    }
    return googleError(404, 'notFound');
  });

const sentRaw = (calls: Call[]) => {
  const send = calls.find((c) => c.path === '/messages/send')!;
  return { ...parseRaw((send.body as { raw: string }).raw), body_: send.body };
};

const outcome = async (promise: Promise<unknown>) =>
  promise.then(
    (data) => ({ ok: true as const, data }),
    (err: unknown) => ({ ok: false as const, error: classifyError(err) }),
  );

describe('gmail.send_email', () => {
  test('sends the email and publishes its ids', async () => {
    const { gmail, calls } = gmailWith();
    const reactions = new GmailReactions(gmail);
    const data = await reactions.sendEmail(
      job('gmail.send_email', {
        to: 'a@example.com, b@example.com',
        subject: 'Hi',
        body: 'Thanks',
      }),
    );
    expect(data).toEqual({ messageId: 'sent1', threadId: 'newthread' });
    const { headers, body } = sentRaw(calls);
    expect(headers).toMatchObject({ To: 'a@example.com, b@example.com', Subject: 'Hi' });
    expect(body).toBe('Thanks');
  });

  test('a subject with a line break is refused and sends nothing', async () => {
    const { gmail, calls } = gmailWith();
    const result = await outcome(
      new GmailReactions(gmail).sendEmail(
        job('gmail.send_email', { to: 'a@example.com', subject: 'Hi\r\nBcc: x@y.com', body: 'b' }),
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'invalid_header', retryable: false },
    });
    expect(calls).toEqual([]);
  });

  test.each([
    [{ subject: 's', body: 'b' }, 'invalid_parameter'],
    [{ to: 'nope', subject: 's', body: 'b' }, 'invalid_recipient'],
    [{ to: 'a@example.com', subject: 's', body: 'x'.repeat(100_001) }, 'content_too_long'],
    [{ to: 'a@example.com', subject: '  ', body: 'b' }, 'invalid_parameter'],
  ])('bad parameters %j are refused as %s, without calling Gmail', async (params, code) => {
    const { gmail, calls } = gmailWith();
    const result = await outcome(
      new GmailReactions(gmail).sendEmail(job('gmail.send_email', params)),
    );
    expect(result).toMatchObject({ ok: false, error: { code, retryable: false } });
    expect(calls).toEqual([]);
  });

  test.each([
    [answer(429), 'rate_limited', true],
    [answer(503), 'gmail_unavailable', true],
    [googleError(403, 'insufficientPermissions'), 'gmail_forbidden', false],
    [googleError(400, 'invalidArgument'), 'gmail_rejected', false],
  ])('a Gmail failure gives a failed result: %#', async (response, code, retryable) => {
    const { gmail } = gmailWith((call) => (call.path === '/messages/send' ? response : undefined));
    const result = await outcome(
      new GmailReactions(gmail).sendEmail(
        job('gmail.send_email', { to: 'a@example.com', subject: 's', body: 'b' }),
      ),
    );
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ code, retryable }) });
  });
});

describe('gmail.reply_to_email', () => {
  test('answers the sender in the original thread, threaded for every client', async () => {
    const { gmail, calls } = gmailWith();
    const data = await new GmailReactions(gmail).replyToEmail(
      job('gmail.reply_to_email', { messageId: 'orig1', body: 'On its way!' }),
    );
    expect(data).toEqual({ messageId: 'sent1', threadId: 'thread1' });
    const read = calls[0]!;
    expect(read.url.searchParams.get('format')).toBe('metadata');
    expect(read.url.searchParams.getAll('metadataHeaders')).toContain('Message-ID');
    const { headers, body, body_ } = sentRaw(calls);
    expect(body_).toMatchObject({ threadId: 'thread1' });
    expect(headers).toMatchObject({
      To: 'customer@example.com',
      Subject: 'Re: Where is my order?',
      'In-Reply-To': '<2@mail.example.com>',
      References: '<1@mail.example.com> <2@mail.example.com>',
    });
    expect(body).toBe('On its way!');
  });

  test('prefers Reply-To over From', async () => {
    const withReplyTo = {
      ...original,
      payload: {
        headers: [...original.payload.headers, { name: 'Reply-To', value: 'support@example.org' }],
      },
    };
    const { gmail, calls } = gmailWith((call) =>
      call.path === '/messages/orig1' ? answer(200, withReplyTo) : undefined,
    );
    await new GmailReactions(gmail).replyToEmail(
      job('gmail.reply_to_email', { messageId: 'orig1', body: 'b' }),
    );
    expect(sentRaw(calls).headers.To).toBe('support@example.org');
  });

  test('an original whose headers try an injection is answered safely', async () => {
    const crafted = {
      ...original,
      payload: {
        headers: [
          { name: 'Subject', value: 'Hi\r\nBcc: spy@evil.example' },
          { name: 'From', value: 'x@example.com' },
          { name: 'Message-ID', value: '<3@mail.example.com>\r\nBcc: spy@evil.example' },
        ],
      },
    };
    const { gmail, calls } = gmailWith((call) =>
      call.path === '/messages/orig1' ? answer(200, crafted) : undefined,
    );
    await new GmailReactions(gmail).replyToEmail(
      job('gmail.reply_to_email', { messageId: 'orig1', body: 'b' }),
    );
    const { text, headers } = sentRaw(calls);
    expect(text).not.toMatch(/^Bcc:/m);
    expect(headers.Subject).toBe('Re: Hi Bcc: spy@evil.example');
    expect(headers['In-Reply-To']).toBe('<3@mail.example.com>');
  });

  test('an email with no valid sender is invalid_recipient and sends nothing', async () => {
    const anonymous = { ...original, payload: { headers: [{ name: 'From', value: 'nobody' }] } };
    const { gmail, calls } = gmailWith((call) =>
      call.path === '/messages/orig1' ? answer(200, anonymous) : undefined,
    );
    const result = await outcome(
      new GmailReactions(gmail).replyToEmail(
        job('gmail.reply_to_email', { messageId: 'orig1', body: 'b' }),
      ),
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_recipient' } });
    expect(calls.some((c) => c.path === '/messages/send')).toBe(false);
  });

  test('a deleted original is not_found and not retryable', async () => {
    const { gmail } = gmailWith();
    const result = await outcome(
      new GmailReactions(gmail).replyToEmail(
        job('gmail.reply_to_email', { messageId: 'gone', body: 'b' }),
      ),
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found', retryable: false } });
  });

  test('a message id that is not one is refused before any call', async () => {
    const { gmail, calls } = gmailWith();
    const result = await outcome(
      new GmailReactions(gmail).replyToEmail(
        job('gmail.reply_to_email', { messageId: '../profile', body: 'b' }),
      ),
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_parameter' } });
    expect(calls).toEqual([]);
  });
});

describe('the REActions', () => {
  test('replySubject adds Re: once', () => {
    expect(replySubject('Hello')).toBe('Re: Hello');
    expect(replySubject('RE: Hello')).toBe('RE: Hello');
    expect(replySubject('')).toBe('Re:');
  });

  test('every declared REAction has a handler that publishes its declared outputs', () => {
    const { gmail } = gmailWith();
    const handlers = new GmailReactions(gmail).handlers;
    expect(Object.keys(handlers).sort()).toEqual(manifest.reactions.map((r) => r.id).sort());
    for (const reaction of manifest.reactions) {
      expect(reaction.outputs.map((o) => o.key).sort()).toEqual(['messageId', 'threadId']);
    }
  });
});
