import { Injectable, Logger } from '@nestjs/common';
import { ActionHandler, PollError, type PolledEvent, type PollFunction } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';
import { GmailApi, GmailError } from '../gmail/api.ts';
import { type GmailMessage, receivedEmailData } from '../gmail/message.ts';

interface HistoryRecord {
  id: string;
  messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[];
}
interface HistoryList {
  history?: HistoryRecord[];
  nextPageToken?: string;
  /** The mailbox's current history id. */
  historyId: string;
}

/** What `gmail.email_received` keeps between two polls. */
interface Cursor {
  /** The label it watches: another one starts over. */
  label: string;
  /** Gmail's history id everything up to is dealt with. */
  historyId: string;
}

export const DEFAULT_LABEL = 'INBOX';
/** A Gmail label id: a system name (`INBOX`) or `Label_<n>`; checked before it reaches a query. */
export const LABEL_ID = /^[A-Za-z0-9_-]{1,200}$/;
const PAGE_SIZE = 100;
/** History pages read in one poll; the rest wait for the next tick. */
const MAX_PAGES = 5;

/** The label to watch: the parameter, `INBOX` when it is not set. */
export function labelOf(params: KeyValues): string {
  const value = params.label;
  if (value === undefined || value === null || value === '') return DEFAULT_LABEL;
  if (typeof value !== 'string' || !LABEL_ID.test(value)) {
    throw new PollError('invalid_parameter', 'label is not a Gmail label id');
  }
  return value;
}

const cursorOf = (value: unknown, label: string): Cursor | null => {
  const c = value as Partial<Cursor> | null;
  return c && c.label === label && typeof c.historyId === 'string' && /^\d+$/.test(c.historyId)
    ? { label, historyId: c.historyId }
    : null;
};

/** The occurrence of one email: the keys `gmail.email_received` declares in the manifest. */
export const emailEvent = (message: GmailMessage): PolledEvent => ({
  // Gmail's message id is immutable: it identifies this occurrence for good (ADR-0025).
  key: `message:${message.id}`,
  data: receivedEmailData(message),
});

/**
 * `gmail.email_received`: a new email in a label, found by polling the mailbox history (#276).
 * `handlePollTick` (ADR-0025) calls it with the cursor it returned last time, drops the keys
 * already emitted and sends each new event to the engine once, in the transaction that stores
 * the cursor.
 *
 * - The first poll records the mailbox's current history id and emits nothing: enabling a
 *   workflow on a full inbox starts no run.
 * - Gmail keeps history for about a week. A history id it no longer knows (`404`) restarts the
 *   cursor from now: emails received in that gap never fire, which the README documents.
 * - Nothing of an email (address, subject, body) is logged.
 */
@Injectable()
export class EmailReceived {
  private readonly logger = new Logger('EmailReceived');

  constructor(private readonly api: GmailApi) {}

  @ActionHandler('gmail.email_received')
  readonly poll: PollFunction = async ({ triggerId, params, accessToken, cursor, maxEvents }) => {
    if (!accessToken) throw new PollError('token_missing', 'no access token for Gmail');
    const label = labelOf(params);
    const previous = cursorOf(cursor, label);
    if (!previous) return { events: [], cursor: await this.now(accessToken, label) };

    // New messages in the label, oldest first, each with the history record that added it.
    const added: { id: string; record: string }[] = [];
    const seen = new Set<string>();
    let pageToken: string | undefined;
    let current = previous.historyId;
    let lastRecord = previous.historyId;
    try {
      for (let page = 0; page < MAX_PAGES; page++) {
        const list = await this.api.request<HistoryList>(accessToken, 'GET', '/history', {
          query: {
            startHistoryId: previous.historyId,
            historyTypes: 'messageAdded',
            labelId: label,
            maxResults: PAGE_SIZE,
            pageToken,
          },
        });
        current = list.historyId;
        for (const record of list.history ?? []) {
          lastRecord = record.id;
          for (const { message } of record.messagesAdded ?? []) {
            if (message.labelIds && !message.labelIds.includes(label)) continue;
            if (seen.has(message.id)) continue;
            seen.add(message.id);
            added.push({ id: message.id, record: record.id });
          }
        }
        pageToken = list.nextPageToken;
        if (!pageToken || added.length > maxEvents) break;
      }
    } catch (err) {
      if (err instanceof GmailError && err.code === 'not_found') {
        this.logger.warn(`trigger ${triggerId}: history expired, restarting from now`);
        return { events: [], cursor: await this.now(accessToken, label) };
      }
      throw err;
    }

    const events: PolledEvent[] = [];
    for (const { id, record } of added) {
      if (events.length === maxEvents) {
        // Cut short: the next poll starts just before the record of the first email not sent.
        // An email of that record already sent comes back and is dropped by its key.
        return { events, cursor: { label, historyId: (BigInt(record) - 1n).toString() } };
      }
      const message = await this.message(accessToken, id);
      if (message) events.push(emailEvent(message));
    }
    // Pages left unread: carry on after the last record read. Otherwise everything is read.
    const next = pageToken ? lastRecord : current;
    return { events, cursor: { label, historyId: next } };
  };

  /** The cursor at the mailbox's current point: nothing before it fires. */
  private async now(token: string, label: string): Promise<Cursor> {
    const profile = await this.api.request<{ historyId: string }>(token, 'GET', '/profile');
    return { label, historyId: profile.historyId };
  }

  /** One message in full, or null when it was deleted since it arrived. */
  private async message(token: string, id: string): Promise<GmailMessage | null> {
    try {
      return await this.api.request<GmailMessage>(
        token,
        'GET',
        `/messages/${encodeURIComponent(id)}`,
        { query: { format: 'full' } },
      );
    } catch (err) {
      if (err instanceof GmailError && err.code === 'not_found') return null;
      throw err;
    }
  }
}
