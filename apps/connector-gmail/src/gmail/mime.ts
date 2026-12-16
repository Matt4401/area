import { ReactionError } from '@area/connector-kit';

/**
 * Building the raw email `users.messages.send` takes (#277): RFC 5322 headers, a UTF-8 plain text
 * body, the whole base64url encoded. Values often come from trigger data, an email someone else
 * wrote: nothing reaches a header unchecked.
 */

export interface OutgoingEmail {
  readonly to: readonly string[];
  readonly subject: string;
  readonly body: string;
  /** For a reply: the original's `Message-ID`, and the thread's `References`. */
  readonly inReplyTo?: string;
  readonly references?: readonly string[];
}

/** Most recipients one email may have. */
export const MAX_RECIPIENTS = 10;
/** References kept in a reply: the oldest ones are dropped, as mail clients do. */
const MAX_REFERENCES = 20;

const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
/**
 * A plain address (`local@domain`): no display name, no quoted local part, nothing a header
 * parser could read as a separator, a comment or a second address.
 */
const ADDRESS = new RegExp(
  `^[A-Za-z0-9.!#$%&'*+/=?^_\`{|}~-]{1,64}@(?:${LABEL}\\.)+[A-Za-z]{2,63}$`,
);
/** A `msg-id`, as `<local@host>`; anything else in a `Message-ID` or `References` is dropped. */
const MESSAGE_ID = /<[^<>\s@]{1,250}@[^<>\s@]{1,250}>/g;
const LINE_BREAK = /[\r\n]/;

const invalidHeader = (name: string) =>
  new ReactionError('invalid_header', `${name} must not contain a line break`, false);

/** Refuses a CR or LF: one would let a value add headers, such as a hidden `Bcc`. */
export function singleLine(name: string, value: string): string {
  if (LINE_BREAK.test(value)) throw invalidHeader(name);
  return value;
}

/** `to` as typed: addresses separated by commas or semicolons, 1 to `MAX_RECIPIENTS`. */
export function recipientsOf(value: string): string[] {
  singleLine('to', value);
  const addresses = value
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (addresses.length === 0) {
    throw new ReactionError('invalid_recipient', 'to needs at least one address', false);
  }
  if (addresses.length > MAX_RECIPIENTS) {
    throw new ReactionError(
      'invalid_recipient',
      `to takes at most ${MAX_RECIPIENTS} addresses`,
      false,
    );
  }
  for (const address of addresses) {
    if (address.length > 254 || !ADDRESS.test(address)) {
      // The address itself stays out of the message: it would end up in logs and run history.
      throw new ReactionError('invalid_recipient', 'to holds an address that is not valid', false);
    }
  }
  return addresses;
}

/** The plain address of a `From` or `Reply-To` value (`Name <a@b.c>` or `a@b.c`), if valid. */
export function addressOf(header: string): string | undefined {
  const bracketed = /<([^<>\s]+)>\s*$/.exec(header)?.[1];
  const address = (bracketed ?? header).trim();
  return address.length <= 254 && ADDRESS.test(address) ? address : undefined;
}

/** The `msg-id`s found in a header value, in order. */
export const messageIdsOf = (header: string): string[] => header.match(MESSAGE_ID) ?? [];

/**
 * A header value as RFC 2047 encoded words when it is not plain ASCII, folded so no line passes
 * 76 characters. Each word holds whole characters: a multi-byte one is never split.
 */
export function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words: string[] = [];
  let chunk = '';
  for (const char of value) {
    // 39 bytes of UTF-8 give 52 base64 characters: with `=?UTF-8?B?` and `?=`, 64 per word,
    // which leaves room for `Subject: ` on the first line within 78 characters.
    if (Buffer.byteLength(chunk + char) > 39) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

/** The raw message, base64url encoded, ready for `messages.send`. */
export function buildRawEmail(email: OutgoingEmail): string {
  const to = email.to.map((address) => singleLine('to', address));
  if (to.length === 0) throw new ReactionError('invalid_recipient', 'to needs an address', false);
  const subject = singleLine('subject', email.subject);
  const references = (email.references ?? []).slice(-MAX_REFERENCES);
  for (const id of [email.inReplyTo ?? '', ...references]) {
    // Callers pass ids from `messageIdsOf`; this catches one that was not.
    if (id && !new RegExp(`^${MESSAGE_ID.source}$`).test(id)) throw invalidHeader('References');
  }

  const body = Buffer.from(email.body.replace(/\r?\n/g, '\r\n'), 'utf8')
    .toString('base64')
    .replace(/.{76}(?=.)/g, '$&\r\n');
  const lines = [
    `To: ${to.join(', ')}`,
    `Subject: ${encodeHeader(subject)}`,
    ...(email.inReplyTo ? [`In-Reply-To: ${email.inReplyTo}`] : []),
    ...(references.length ? [`References: ${references.join('\r\n ')}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}
