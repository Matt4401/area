import { Controller, Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { Payload } from '@nestjs/microservices';
import type { ConnectorManifest, KeyValues, Message } from '@area/contracts';
import type { Db } from '@area/db';
import { OnMessage } from '@area/messaging';
import { CONNECTOR_DB_CLIENT, CONNECTOR_MANIFEST } from './manifest.token.ts';
import { handlePollTick, type PollFunction } from './poll.ts';
import { handleReactionJob, ReactionError } from './reaction.ts';
import { TokenClient } from './token.client.ts';

type Tick = Message<'poll.tick.v1'>['payload'];
type Job = Message<'reaction.job.v1'>['payload'];

/**
 * Runs one REAction job: returns the node's data, or throws (a `ReactionError`, or an HTTP or
 * network error `classifyError` reads).
 */
export type ReactionFunction = (job: Job) => Promise<KeyValues>;

/** What a `@NodeGuard` gets before a node runs. */
export interface GuardedNode {
  readonly kind: 'action' | 'reaction';
  /** The node's id in the manifest. */
  readonly node: string;
  readonly userId: string;
  readonly params: KeyValues;
  /** Set for an Action of a service with `auth: oauth2`; a REAction asks `TokenClient` itself. */
  readonly accessToken: string | undefined;
}
export type NodeGuardFunction = (node: GuardedNode) => Promise<void>;

const NODES = Symbol('area.connector-kit.nodes');

interface Declared {
  readonly kind: 'action' | 'reaction' | 'guard';
  /** The node's id; empty for a guard. */
  readonly id: string;
  readonly key: string;
}

/** Marks a method, or a property holding a function: both are read from the provider's instance. */
const declare =
  <F>(kind: Declared['kind'], id: string) =>
  <K extends string>(target: Record<K, F>, key: K): void => {
    const known = (Reflect.getMetadata(NODES, target) ?? []) as Declared[];
    Reflect.defineMetadata(NODES, [...known, { kind, id, key }], target);
  };

/**
 * Marks the poll function of an Action of the manifest (ADR-0025). Every Action needs exactly
 * one, on a provider of the connector's modules, or the connector refuses to start.
 *
 * @example
 * @Injectable()
 * class GitHubActions {
 *   @ActionHandler('github.issue_opened')
 *   readonly issueOpened: PollFunction = async ({ params, accessToken, cursor }) => { ... };
 * }
 */
export const ActionHandler = (id: string) => declare<PollFunction>('action', id);

/** Marks the function that runs a REAction of the manifest (ADR-0024), like `@ActionHandler`. */
export const ReactionHandler = (id: string) => declare<ReactionFunction>('reaction', id);

/**
 * Marks a check that runs before every Action poll and every REAction of the connector, and
 * throws to refuse one. It cannot be forgotten on a new node.
 */
export const NodeGuard = () => declare<NodeGuardFunction>('guard', '');

/** Finds the handlers at startup and checks they match the manifest, one for one. */
@Injectable()
export class NodeRegistry implements OnModuleInit {
  private readonly actions = new Map<string, PollFunction>();
  private readonly reactions = new Map<string, ReactionFunction>();
  private readonly guards: NodeGuardFunction[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    @Inject(CONNECTOR_MANIFEST) private readonly manifest: ConnectorManifest,
  ) {}

  onModuleInit(): void {
    const problems: string[] = [];
    for (const { instance } of this.discovery.getProviders() as { instance: unknown }[]) {
      if (!instance || typeof instance !== 'object') continue;
      for (const { kind, id, key } of (Reflect.getMetadata(NODES, instance) ?? []) as Declared[]) {
        const value = (instance as Record<string, unknown>)[key];
        if (typeof value !== 'function') {
          problems.push(`${instance.constructor.name}.${key} is not a function`);
          continue;
        }
        const handler: unknown = value.bind(instance);
        if (kind === 'guard') {
          this.guards.push(handler as NodeGuardFunction);
          continue;
        }
        const handlers: Map<string, unknown> = kind === 'action' ? this.actions : this.reactions;
        if (handlers.has(id)) problems.push(`two handlers for the ${kind} ${id}`);
        handlers.set(id, handler);
      }
    }
    problems.push(
      ...mismatches('action', this.manifest.actions, this.actions),
      ...mismatches('reaction', this.manifest.reactions, this.reactions),
    );
    if (problems.length > 0) throw new Error(problems.join('; '));
  }

  /** The poll function of an Action, behind the guards; undefined when it is not offered here. */
  action(id: string): PollFunction | undefined {
    const poll = this.actions.get(id);
    if (!poll) return undefined;
    return async (context) => {
      const { userId, params, accessToken } = context;
      await this.guard({ kind: 'action', node: id, userId, params, accessToken });
      return poll(context);
    };
  }

  /** Like `action`, for a REAction. */
  reaction(id: string): ReactionFunction | undefined {
    const run = this.reactions.get(id);
    if (!run) return undefined;
    return async (job) => {
      const { userId, params } = job;
      await this.guard({ kind: 'reaction', node: id, userId, params, accessToken: undefined });
      return run(job);
    };
  }

  private async guard(node: GuardedNode): Promise<void> {
    for (const check of this.guards) await check(node);
  }
}

function mismatches(
  kind: 'action' | 'reaction',
  declared: readonly { id: string }[],
  handlers: ReadonlyMap<string, unknown>,
): string[] {
  const ids = new Set(declared.map((node) => node.id));
  const decorator = kind === 'action' ? '@ActionHandler' : '@ReactionHandler';
  return [
    ...[...ids].filter((id) => !handlers.has(id)).map((id) => `${kind} ${id} has no ${decorator}`),
    ...[...handlers.keys()]
      .filter((id) => !ids.has(id))
      .map((id) => `${decorator}('${id}') names no ${kind} of the manifest`),
  ];
}

/** Runs the work core sends to the connector with the handlers of the registry. */
@Injectable()
export class NodeRunner {
  private readonly logger = new Logger('Nodes');

  constructor(
    @Inject(CONNECTOR_DB_CLIENT) private readonly db: Db,
    private readonly registry: NodeRegistry,
    private readonly tokens: TokenClient,
    @Inject(CONNECTOR_MANIFEST) private readonly manifest: ConnectorManifest,
  ) {}

  /** Polls one trigger; each new occurrence goes to the engine once, as `event.detected`. */
  async poll(tick: Tick): Promise<void> {
    const outcome = await handlePollTick(this.db, tick, {
      poll: this.registry.action(tick.action),
      tokens: this.manifest.auth.type === 'oauth2' ? this.tokens : undefined,
    });
    this.logger.debug(`${tick.action}: ${outcome.status}`);
  }

  /** Runs one REAction once per `runId + attempt + nodeId + try` and reports its outcome. */
  react(job: Job): Promise<void> {
    // `async`: a throw must reach `handleReactionJob` as a rejection, or the job stays claimed.
    return handleReactionJob(this.db, job, async (claimed) => {
      const run = this.registry.reaction(claimed.reaction);
      if (!run) {
        throw new ReactionError('unknown_reaction', `${claimed.reaction} is not offered here`);
      }
      return await run(claimed);
    });
  }
}

/**
 * The consumer of the connector's queue (ADR-0008). Both messages are acked in every case: the
 * next tick is the retry of a poll (ADR-0025), and core decides on the retries of a REAction
 * from its `job.result` (ADR-0024).
 */
export function nodesController(queue: string) {
  @Controller()
  class NodesController {
    constructor(readonly runner: NodeRunner) {}

    @OnMessage(queue, 'poll.tick.v1')
    onPollTick(@Payload() message: Message<'poll.tick.v1'>): Promise<void> {
      return this.runner.poll(message.payload);
    }

    @OnMessage(queue, 'reaction.job.v1')
    onReactionJob(@Payload() message: Message<'reaction.job.v1'>): Promise<void> {
      return this.runner.react(message.payload);
    }
  }
  return NodesController;
}
