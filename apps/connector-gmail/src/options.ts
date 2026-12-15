import { Injectable } from '@nestjs/common';
import { type OptionsContext, OptionsFor, ReactionError } from '@area/connector-kit';
import { MAX_PARAM_OPTIONS, type ParamOption } from '@area/contracts';
import { LABEL_ID } from './actions/email-received.ts';
import { GmailApi } from './gmail/api.ts';

interface Label {
  id: string;
  name: string;
  type?: 'system' | 'user';
}

/** System labels by id, with the name Gmail shows; in the order the picker lists them. */
const SYSTEM_LABELS: Readonly<Record<string, string>> = {
  INBOX: 'Inbox',
  IMPORTANT: 'Important',
  STARRED: 'Starred',
  UNREAD: 'Unread',
  SENT: 'Sent',
  CATEGORY_PERSONAL: 'Category: Primary',
  CATEGORY_SOCIAL: 'Category: Social',
  CATEGORY_PROMOTIONS: 'Category: Promotions',
  CATEGORY_UPDATES: 'Category: Updates',
  CATEGORY_FORUMS: 'Category: Forums',
  SPAM: 'Spam',
  TRASH: 'Trash',
};
/**
 * Never offered: every autosave of a draft adds a new message to the history, so a trigger on
 * `DRAFT` would fire again and again; `CHAT` holds no email.
 */
const HIDDEN = new Set(['DRAFT', 'CHAT']);
const ORDER = Object.keys(SYSTEM_LABELS);
const MAX_LABEL = 200;

/**
 * The labels a user can watch (#275): system labels first, `INBOX` at the top, then the user's
 * own labels by name. The value is the label id, the one `users.history.list` filters on.
 */
export async function listLabels(token: string, api: GmailApi): Promise<ParamOption[]> {
  const { labels = [] } = await api.request<{ labels?: Label[] }>(token, 'GET', '/labels');
  const usable = labels.filter((l) => !HIDDEN.has(l.id) && LABEL_ID.test(l.id) && l.name);
  const system = usable
    .filter((l) => l.type === 'system' || l.id in SYSTEM_LABELS)
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  const user = usable
    .filter((l) => !system.includes(l))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...system, ...user]
    .slice(0, MAX_PARAM_OPTIONS)
    .map((l) => ({ value: l.id, label: (SYSTEM_LABELS[l.id] ?? l.name).slice(0, MAX_LABEL) }));
}

/** Known system labels in `SYSTEM_LABELS` order; others after them. */
const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

@Injectable()
export class LabelOptions {
  constructor(private readonly api: GmailApi) {}

  /** The kit answers `not_connected` before calling this for a user who never connected Google. */
  @OptionsFor('gmail.email_received', 'label')
  async emailReceived({ token }: OptionsContext) {
    // The kit gives a token because the manifest has `auth`; a missing one is a wiring mistake.
    if (!token) throw new ReactionError('token_not_connected', 'Gmail is not connected', false);
    return await listLabels(token, this.api);
  }
}
