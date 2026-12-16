import { Module } from '@nestjs/common';

/**
 * The nodes of this connector: `@ActionHandler`, `@ReactionHandler` and `@OptionsFor` mark their
 * code on these providers. The kit consumes the queue, routes to them, and refuses to start when
 * they do not match the manifest.
 */
@Module({
  providers: [],
})
export class NodesModule {}
