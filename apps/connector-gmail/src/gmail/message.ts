/**
 * Reading a Gmail message (`users.messages.get`, `format=full`). An email is untrusted data: only
 * its headers and its `text/plain` part are read, nothing is rendered as HTML nor logged.
 */

export interface MessagePart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: MessagePart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  /** A short extract of the body, HTML-escaped by Gmail. */
  snippet?: string;
  /** When Gmail received it, in epoch milliseconds, as a string. */
  internalDate?: string;
  payload?: MessagePart;
}

/** The engine keeps at most 64 KB of a payload: the body is cut here, not there (#276). */
export const MAX_BODY_BYTES = 8 * 1024;
/** Headers are short in practice; a crafted one must not fill the payload. */
const MAX_HEADER = 2_000;

/** The value of a top-level header, by case-insensitive name, or `''`. */
export function headerOf(message: GmailMessage, name: string): string {
  const wanted = name.toLowerCase();
  const found = message.payload?.headers?.find((h) => h.name.toLowerCase() === wanted);
  return found?.value ?? '';
}

/** `text` cut to `max` UTF-8 bytes, without leaving half a character at the end. */
export function cutBytes(text: string, max: number): string {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= max) return text;
  return bytes.subarray(0, max).toString('utf8').replace(/�+$/, '');
}

const walk = function* (part: MessagePart | undefined): Generator<MessagePart> {
  if (!part) return;
  yield part;
  for (const child of part.parts ?? []) yield* walk(child);
};

/** The first `text/plain` part that is not an attached file, decoded; `''` when there is none. */
export function plainTextOf(message: GmailMessage): string {
  for (const part of walk(message.payload)) {
    if (part.mimeType === 'text/plain' && !part.filename && part.body?.data) {
      return Buffer.from(part.body.data, 'base64url').toString('utf8');
    }
  }
  return '';
}

/** Whether a part carries a file name: an attachment, inline or not. */
export const hasAttachments = (message: GmailMessage): boolean =>
  [...walk(message.payload)].some((part) => Boolean(part.filename));

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Gmail's snippet with its HTML entities turned back into text: it is never shown as HTML. */
export function snippetText(snippet: string | undefined): string {
  return (snippet ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** The keys `gmail.email_received` publishes, as declared in the manifest (#276). */
export function receivedEmailData(message: GmailMessage) {
  const received = Number(message.internalDate);
  return {
    subject: headerOf(message, 'Subject').slice(0, MAX_HEADER),
    from: headerOf(message, 'From').slice(0, MAX_HEADER),
    to: headerOf(message, 'To').slice(0, MAX_HEADER),
    snippet: snippetText(message.snippet),
    bodyText: cutBytes(plainTextOf(message), MAX_BODY_BYTES),
    messageId: message.id,
    threadId: message.threadId,
    url: `https://mail.google.com/mail/#all/${encodeURIComponent(message.id)}`,
    receivedAt: new Date(Number.isFinite(received) && received > 0 ? received : 0).toISOString(),
    hasAttachments: hasAttachments(message),
  };
}
