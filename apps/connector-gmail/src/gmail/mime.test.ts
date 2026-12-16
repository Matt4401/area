import { describe, expect, test } from 'vitest';
import {
  addressOf,
  buildRawEmail,
  encodeHeader,
  MAX_RECIPIENTS,
  messageIdsOf,
  recipientsOf,
} from './mime.ts';
import { parseRaw } from '../test-support.ts';

/** An RFC 2047 value decoded back, the way a mail client shows it. */
const decodeHeader = (value: string) =>
  value
    .split(' ')
    .map((word) => {
      const m = /^=\?UTF-8\?B\?(.*)\?=$/.exec(word);
      return m ? Buffer.from(m[1]!, 'base64').toString('utf8') : word;
    })
    .join('');

describe('buildRawEmail', () => {
  test('builds a UTF-8 plain text email', () => {
    const { headers, body, text } = parseRaw(
      buildRawEmail({
        to: ['a@example.com', 'b@example.org'],
        subject: 'Hello',
        body: 'Hi\nthere',
      }),
    );
    expect(headers).toMatchObject({
      To: 'a@example.com, b@example.org',
      Subject: 'Hello',
      'MIME-Version': '1.0',
      'Content-Type': 'text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding': 'base64',
    });
    expect(headers).not.toHaveProperty('Bcc');
    expect(body).toBe('Hi\r\nthere');
    expect(text.split('\r\n').every((line) => line.length <= 998)).toBe(true);
  });

  test('a non-ASCII subject is RFC 2047 encoded, folded, and reads back whole', () => {
    const subject = 'Votre commande à été expédiée 🚚 — merci beaucoup pour votre confiance !';
    const raw = buildRawEmail({ to: ['a@example.com'], subject, body: 'é' });
    const { headers, text, body } = parseRaw(raw);
    expect(decodeHeader(headers.Subject!)).toBe(subject);
    const subjectLines = text.slice(text.indexOf('Subject:')).split('\r\n').slice(0, 2);
    expect(subjectLines[1]).toMatch(/^ =\?UTF-8\?B\?/);
    expect(subjectLines.every((line) => line.length <= 78)).toBe(true);
    expect(body).toBe('é');
  });

  test('a long body is wrapped at 76 characters of base64', () => {
    const { text, body } = parseRaw(
      buildRawEmail({ to: ['a@example.com'], subject: 's', body: 'x'.repeat(5000) }),
    );
    const bodyLines = text.split('\r\n\r\n')[1]!.split('\r\n');
    expect(bodyLines.every((line) => line.length <= 76)).toBe(true);
    expect(body).toBe('x'.repeat(5000));
  });

  test.each([
    ['subject', { subject: 'Hi\r\nBcc: spy@evil.example' }],
    ['subject', { subject: 'Hi\nBcc: spy@evil.example' }],
    ['to', { to: ['a@example.com\r\nBcc: spy@evil.example'] }],
  ])('a line break in %s is refused as invalid_header', (_field, over) => {
    expect(() =>
      buildRawEmail({ to: ['a@example.com'], subject: 's', body: 'b', ...over }),
    ).toThrow(expect.objectContaining({ code: 'invalid_header', retryable: false }));
  });

  test('a reply carries In-Reply-To and References, and refuses a crafted id', () => {
    const { headers } = parseRaw(
      buildRawEmail({
        to: ['a@example.com'],
        subject: 'Re: x',
        body: 'b',
        inReplyTo: '<2@mail.example.com>',
        references: ['<1@mail.example.com>', '<2@mail.example.com>'],
      }),
    );
    expect(headers['In-Reply-To']).toBe('<2@mail.example.com>');
    expect(headers.References).toBe('<1@mail.example.com> <2@mail.example.com>');
    expect(() =>
      buildRawEmail({
        to: ['a@example.com'],
        subject: 's',
        body: 'b',
        inReplyTo: '<x@y>\r\nBcc: spy@evil.example',
      }),
    ).toThrow(expect.objectContaining({ code: 'invalid_header' }));
  });
});

describe('recipientsOf', () => {
  test('splits on commas and semicolons and trims', () => {
    expect(recipientsOf(' a@example.com ;b.c+d@sub.example.org,, ')).toEqual([
      'a@example.com',
      'b.c+d@sub.example.org',
    ]);
  });

  test.each([
    '',
    ' , ',
    'not-an-address',
    'Name <a@example.com>',
    'a@localhost',
    'a@b@c.com',
    '"q"@x.com',
  ])('%j is refused as invalid_recipient', (value) => {
    expect(() => recipientsOf(value)).toThrow(
      expect.objectContaining({ code: 'invalid_recipient', retryable: false }),
    );
  });

  test(`takes at most ${MAX_RECIPIENTS} addresses`, () => {
    const many = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => `u${i}@example.com`);
    expect(recipientsOf(many.slice(0, MAX_RECIPIENTS).join(','))).toHaveLength(MAX_RECIPIENTS);
    expect(() => recipientsOf(many.join(','))).toThrow(
      expect.objectContaining({ code: 'invalid_recipient' }),
    );
  });

  test('a line break is invalid_header, and no error quotes the address', () => {
    expect(() => recipientsOf('a@example.com\nBcc: b@example.com')).toThrow(
      expect.objectContaining({ code: 'invalid_header' }),
    );
    try {
      recipientsOf('secret-person@nowhere');
    } catch (err) {
      expect((err as Error).message).not.toContain('secret-person');
    }
  });
});

describe('reading the original email', () => {
  test('addressOf takes the bracketed address or a bare one', () => {
    expect(addressOf('Jane Doe <jane@example.com>')).toBe('jane@example.com');
    expect(addressOf('jane@example.com')).toBe('jane@example.com');
    expect(addressOf('"Evil" <x@y.com>\r\nBcc: z@w.com')).toBeUndefined();
    expect(addressOf('')).toBeUndefined();
  });

  test('messageIdsOf keeps only well-formed ids', () => {
    expect(messageIdsOf('<a@x.com> junk <b@y.com>\r\nBcc: c@z.com')).toEqual([
      '<a@x.com>',
      '<b@y.com>',
    ]);
    expect(messageIdsOf('')).toEqual([]);
  });

  test('encodeHeader leaves plain ASCII alone', () => {
    expect(encodeHeader('Order #42 shipped')).toBe('Order #42 shipped');
  });
});
