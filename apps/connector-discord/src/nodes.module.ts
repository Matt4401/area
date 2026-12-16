import { Module } from '@nestjs/common';
import { BotMentioned } from './actions/bot-mentioned.ts';
import { EmojiAdded } from './actions/emoji-added.ts';
import { MemberJoined } from './actions/member-joined.ts';
import { MessagePosted } from './actions/message-posted.ts';
import { DiscordAccess } from './discord/access.ts';
import { discordApiProvider, DiscordService } from './discord/discord.service.ts';
import { gifSearchProvider } from './gifs/klipy.provider.ts';
import { ChannelOptions } from './options.ts';
import { DiscordReactions } from './reactions/reactions.ts';

/**
 * The nodes of this connector: `@ActionHandler`, `@ReactionHandler`, `@NodeGuard` (`DiscordAccess`) and `@OptionsFor` mark their
 * code on these providers. The kit consumes the queue, routes to them, and refuses to start when
 * they do not match the manifest.
 */
@Module({
  providers: [
    discordApiProvider,
    gifSearchProvider,
    DiscordService,
    DiscordAccess,
    MessagePosted,
    BotMentioned,
    EmojiAdded,
    MemberJoined,
    DiscordReactions,
    ChannelOptions,
  ],
})
export class NodesModule {}
