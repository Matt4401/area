import { Injectable } from '@nestjs/common';
import { ReactionError } from '@area/connector-kit';
import type { KeyValues, Message } from '@area/contracts';
import { GmailService } from '../gmail/gmail.service.ts';
import { type GmailMessage, headerOf } from '../gmail/message.ts';
import { addressOf, buildRawEmail, messageIdsOf, recipientsOf } from '../gmail/mime.ts';

type Job = Message<'reaction.job.v1'>['payload'];
export type Reaction = (job: Job) => Promise<KeyValues>;

/** Limits the manifest declares, checked again here: params may come from earlier nodes. */
export const LIMITS = { to: 2_000, subject: 500, body: 100_000 } as const;
const GMAIL_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** A non-empty text of at most `max` characters. */
function textOf(params: KeyValues, key: string, max: number): string {
  const value = params[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ReactionError('invalid_parameter', `${key} is required`, false);
  }
  if (value.length > max) {
    throw new ReactionError('content_too_long', `${key} is longer than ${max} characters`, false);
  }
  return value;
}

/** `Re: <subject>`, unless it already starts with one; folded lines become spaces. */
export function replySubject(original: string): string {
  const subject = original.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return /^re:/i.test(subject) ? subject : `Re: ${subject}`.trimEnd();
}

interface Sent {
  id: string;
  threadId: string;
}

/**
 * The Gmail REActions (#277). Each one acts with the user's own token, asked from `credentials`
 * at that moment. The kit's `handleReactionJob` makes a redelivered job run once; the one gap is
 * a crash between Gmail's answer and the commit of the result, which can send an email twice:
 * `messages.send` takes no idempotency key (see the README).
 */
@Injectable()
export class GmailReactions {
  constructor(private readonly gmail: GmailService) {}

  /** `gmail.send_email`. Every check runs before the token is asked for. */
  readonly sendEmail: Reaction = async (job) => {
    const to = recipientsOf(textOf(job.params, 'to', LIMITS.to));
    const subject = textOf(job.params, 'subject', LIMITS.subject);
    const body = textOf(job.params, 'body', LIMITS.body);
    const raw = buildRawEmail({ to, subject, body });
    return await this.gmail.withToken(job.userId, async (token, api) => {
      const sent = await api.request<Sent>(token, 'POST', '/messages/send', { body: { raw } });
      return { messageId: sent.id, threadId: sent.threadId };
    });
  };

  /**
   * `gmail.reply_to_email`: answers the sender (its `Reply-To`, else its `From`) in the original
   * thread, with `In-Reply-To` and `References` so every mail client threads it.
   */
  readonly replyToEmail: Reaction = async (job) => {
    const messageId = textOf(job.params, 'messageId', 100);
    if (!GMAIL_ID.test(messageId)) {
      throw new ReactionError('invalid_parameter', 'messageId is not a Gmail message id', false);
    }
    const body = textOf(job.params, 'body', LIMITS.body);
    return await this.gmail.withToken(job.userId, async (token, api) => {
      const original = await api.request<GmailMessage>(token, 'GET', `/messages/${messageId}`, {
        query: {
          format: 'metadata',
          metadataHeaders: ['Message-ID', 'References', 'Subject', 'From', 'Reply-To'],
        },
      });
      const to = addressOf(headerOf(original, 'Reply-To')) ?? addressOf(headerOf(original, 'From'));
      if (!to) {
        throw new ReactionError('invalid_recipient', 'the email has no address to reply to', false);
      }
      const [inReplyTo] = messageIdsOf(headerOf(original, 'Message-ID'));
      const references = [
        ...messageIdsOf(headerOf(original, 'References')),
        ...(inReplyTo ? [inReplyTo] : []),
      ];
      const raw = buildRawEmail({
        to: [to],
        subject: replySubject(headerOf(original, 'Subject')),
        body,
        inReplyTo,
        references,
      });
      const sent = await api.request<Sent>(token, 'POST', '/messages/send', {
        body: { raw, threadId: original.threadId },
      });
      return { messageId: sent.id, threadId: sent.threadId };
    });
  };

  /** By REAction id, as the engine names them in `reaction.job`. */
  get handlers(): Readonly<Record<string, Reaction>> {
    return { 'gmail.send_email': this.sendEmail, 'gmail.reply_to_email': this.replyToEmail };
  }
}
