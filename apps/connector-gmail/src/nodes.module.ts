import { Module } from '@nestjs/common';
import { EmailReceived } from './actions/email-received.ts';
import { gmailApiProvider, GmailService } from './gmail/gmail.service.ts';
import { LabelOptions } from './options.ts';
import { GmailReactions } from './reactions/reactions.ts';

/**
 * The nodes of this connector: `@ActionHandler`, `@ReactionHandler` and `@OptionsFor` mark their
 * code on these providers. The kit consumes the queue, routes to them, and refuses to start when
 * they do not match the manifest.
 */
@Module({
  providers: [gmailApiProvider, GmailService, EmailReceived, LabelOptions, GmailReactions],
})
export class NodesModule {}
