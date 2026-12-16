import { describe, expect, test } from 'vitest';
import {
  cutBytes,
  type GmailMessage,
  hasAttachments,
  headerOf,
  MAX_BODY_BYTES,
  plainTextOf,
  receivedEmailData,
  snippetText,
} from './message.ts';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

const message = (payload: GmailMessage['payload'], over: Partial<GmailMessage> = {}) =>
  ({ id: 'm1', threadId: 't1', internalDate: '1797328800000', payload, ...over }) as GmailMessage;

describe('reading a message', () => {
  test('headers are found whatever their case', () => {
    const m = message({ headers: [{ name: 'subject', value: 'Hi' }] });
    expect(headerOf(m, 'Subject')).toBe('Hi');
    expect(headerOf(m, 'From')).toBe('');
  });

  test('only the text/plain part is read, never the HTML one', () => {
    const m = message({
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/html', body: { data: b64('<script>x</script>') } },
        { mimeType: 'text/plain', body: { data: b64('Plain é') } },
      ],
    });
    expect(plainTextOf(m)).toBe('Plain é');
  });

  test('an HTML-only email has an empty body', () => {
    const m = message({ mimeType: 'text/html', body: { data: b64('<b>hi</b>') } });
    expect(plainTextOf(m)).toBe('');
  });

  test('an attached text file is not the body, but counts as an attachment', () => {
    const m = message({
      mimeType: 'multipart/mixed',
      parts: [{ mimeType: 'text/plain', filename: 'notes.txt', body: { data: b64('file') } }],
    });
    expect(plainTextOf(m)).toBe('');
    expect(hasAttachments(m)).toBe(true);
    expect(hasAttachments(message({ mimeType: 'text/plain' }))).toBe(false);
  });

  test('the body is cut at 8 KB without breaking a character', () => {
    const long = 'é'.repeat(MAX_BODY_BYTES);
    const cut = cutBytes(long, MAX_BODY_BYTES);
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(cut).toBe('é'.repeat(MAX_BODY_BYTES / 2));
    expect(cutBytes('short', MAX_BODY_BYTES)).toBe('short');
  });

  test('the snippet loses its HTML entities', () => {
    expect(snippetText('It&#39;s &lt;b&gt; &amp; &quot;x&quot; &#x263A; &bogus;')).toBe(
      'It\'s <b> & "x" ☺ &bogus;',
    );
    expect(snippetText(undefined)).toBe('');
  });

  test('a message missing its date or headers still gives every key', () => {
    const data = receivedEmailData({ id: 'm9', threadId: 't9' });
    expect(Object.keys(data).sort()).toEqual(
      [
        'subject',
        'from',
        'to',
        'snippet',
        'bodyText',
        'messageId',
        'threadId',
        'url',
        'receivedAt',
        'hasAttachments',
      ].sort(),
    );
    expect(data.receivedAt).toBe('1970-01-01T00:00:00.000Z');
  });
});
