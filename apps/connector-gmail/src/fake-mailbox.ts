import { answer, type Call, fakeGmail, googleError } from './test-support.ts';
import type { GmailMessage } from './gmail/message.ts';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

export interface EmailSpec {
  subject?: string;
  from?: string;
  to?: string;
  text?: string;
  html?: string;
  labelIds?: string[];
  attachment?: string;
}

/**
 * An in-memory mailbox answering the Gmail endpoints the connector uses: `profile`, `history`
 * (from a start id, by label, paginated) and `messages/<id>`. Each delivered email is one history
 * record. History older than `expireBefore` is gone, as Google drops it after about a week.
 */
export function fakeMailbox() {
  let historyId = 1000;
  let count = 0;
  const records: { id: number; messageId: string }[] = [];
  const messages = new Map<string, GmailMessage>();
  const state = { expireBefore: 0, pageSize: 100 };

  const deliver = (spec: EmailSpec = {}): GmailMessage => {
    count++;
    historyId += 3;
    const id = `m${count}`;
    const parts = [
      ...(spec.text === undefined
        ? []
        : [{ mimeType: 'text/plain', filename: '', body: { data: b64(spec.text) } }]),
      ...(spec.html === undefined
        ? []
        : [{ mimeType: 'text/html', filename: '', body: { data: b64(spec.html) } }]),
      ...(spec.attachment
        ? [
            {
              mimeType: 'application/pdf',
              filename: spec.attachment,
              body: { attachmentId: 'a1', size: 10 },
            },
          ]
        : []),
    ];
    const message: GmailMessage = {
      id,
      threadId: `t${count}`,
      labelIds: spec.labelIds ?? ['INBOX', 'UNREAD'],
      snippet: (spec.text ?? '').slice(0, 100).replace(/'/g, '&#39;'),
      internalDate: String(Date.UTC(2026, 11, 15, 10, 0, count)),
      payload: {
        mimeType: 'multipart/mixed',
        headers: [
          { name: 'Subject', value: spec.subject ?? `Email ${count}` },
          { name: 'From', value: spec.from ?? 'Customer <customer@example.com>' },
          { name: 'To', value: spec.to ?? 'team@example.com' },
          { name: 'Message-ID', value: `<${id}@mail.example.com>` },
        ],
        parts,
      },
    };
    messages.set(id, message);
    records.push({ id: historyId, messageId: id });
    return message;
  };

  const respond = (call: Call): Response => {
    if (call.path === '/profile') {
      return answer(200, { emailAddress: 'me@example.com', historyId: String(historyId) });
    }
    if (call.path === '/history') {
      const start = Number(call.url.searchParams.get('startHistoryId'));
      if (start < state.expireBefore) return googleError(404, 'notFound');
      const label = call.url.searchParams.get('labelId');
      const max = Number(call.url.searchParams.get('maxResults') ?? 100);
      const offset = Number(call.url.searchParams.get('pageToken') ?? 0);
      const matching = records.filter((r) => {
        const message = messages.get(r.messageId);
        return r.id > start && (!label || (message?.labelIds ?? []).includes(label));
      });
      const page = matching.slice(offset, offset + Math.min(max, state.pageSize));
      const more = offset + page.length < matching.length;
      return answer(200, {
        history: page.length
          ? page.map((r) => {
              const m = messages.get(r.messageId);
              return {
                id: String(r.id),
                messagesAdded: [
                  { message: { id: r.messageId, threadId: m?.threadId, labelIds: m?.labelIds } },
                ],
              };
            })
          : undefined,
        nextPageToken: more ? String(offset + page.length) : undefined,
        historyId: String(historyId),
      });
    }
    const match = /^\/messages\/([^/]+)$/.exec(call.path);
    if (match && call.method === 'GET') {
      const message = messages.get(decodeURIComponent(match[1]!));
      return message ? answer(200, message) : googleError(404, 'notFound');
    }
    return googleError(400, 'badRequest');
  };

  const fake = fakeGmail((call) => respond(call));
  return {
    ...fake,
    state,
    deliver,
    remove: (id: string) => messages.delete(id),
    get historyId() {
      return historyId;
    },
  };
}
