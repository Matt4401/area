import { Module } from '@nestjs/common';
import { GitHubActions } from './actions/actions.ts';
import { githubApiProvider, GitHubService } from './github/github.service.ts';
import { RepositoryOptions } from './options.ts';
import { GitHubReactions } from './reactions/reactions.ts';

/**
 * The nodes of this connector: `@ActionHandler`, `@ReactionHandler` and `@OptionsFor` mark their
 * code on these providers. The kit consumes the queue, routes to them, and refuses to start when
 * they do not match the manifest.
 */
@Module({
  providers: [githubApiProvider, GitHubService, GitHubActions, GitHubReactions, RepositoryOptions],
})
export class NodesModule {}
