import {
  Controller,
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  SetMetadata,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Ctx, Payload, type RmqContext } from '@nestjs/microservices';
import {
  type ConnectorManifest,
  MAX_PARAM_OPTIONS,
  type Message,
  type ParamOption,
  parseMessage,
} from '@area/contracts';
import { CORE_BROKER_USER, MessageFailure, MessagingClient, OnRequest } from '@area/messaging';
import { CONNECTOR_MANIFEST } from './manifest.token.ts';
import { TokenClient } from './token.client.ts';

/** What an options provider gets for one request. */
export interface OptionsContext {
  readonly userId: string;
  /** The user's access token; null when the service has no `auth`. Use it, never store it. */
  readonly token: string | null;
  /** Values of the parameters the dynamic parameter `dependsOn`, by key. */
  readonly values: Readonly<Record<string, string>>;
}

export type OptionsProvider = (context: OptionsContext) => Promise<readonly ParamOption[]>;

const OPTIONS_FOR = Symbol('area.connector-kit.options-for');

/**
 * Marks a method as the provider of a dynamic `select` parameter's options (#170): the list
 * the user picks from, fetched with their own token. Every dynamic parameter of the manifest
 * needs exactly one, or the connector refuses to start.
 *
 * @example
 * @Injectable()
 * class RepoOptions {
 *   @OptionsFor('github.issue_opened', 'repo')
 *   async repos({ token }: OptionsContext) {
 *     return (await listRepos(token!)).map((r) => ({ value: r.full_name, label: r.full_name }));
 *   }
 * }
 */
export const OptionsFor = (node: string, param: string) =>
  SetMetadata(OPTIONS_FOR, `${node}#${param}`);

/** Dynamic parameters of a manifest, as `node#param`. */
export function dynamicParams(manifest: ConnectorManifest): string[] {
  return [...manifest.actions, ...manifest.reactions].flatMap((node) =>
    node.params
      .filter((param) => param.type === 'select' && 'source' in param && param.source === 'dynamic')
      .map((param) => `${node.id}#${param.key}`),
  );
}

/** Finds the `@OptionsFor` methods at startup and checks they match the manifest. */
@Injectable()
export class OptionsRegistry implements OnModuleInit {
  private readonly providers = new Map<string, OptionsProvider>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    @Inject(CONNECTOR_MANIFEST) private readonly manifest: ConnectorManifest,
  ) {}

  onModuleInit(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const instance: unknown = wrapper.instance;
      if (!instance || typeof instance !== 'object') continue;
      const prototype = Object.getPrototypeOf(instance) as object;
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const method = (instance as Record<string, unknown>)[name];
        if (typeof method !== 'function') continue;
        const target = this.reflector.get<string | undefined>(OPTIONS_FOR, method);
        if (!target) continue;
        if (this.providers.has(target)) throw new Error(`two @OptionsFor('${target}') providers`);
        this.providers.set(target, method.bind(instance) as OptionsProvider);
      }
    }
    const expected = dynamicParams(this.manifest);
    const unknown = [...this.providers.keys()].filter((target) => !expected.includes(target));
    const missing = expected.filter((target) => !this.providers.has(target));
    if (unknown.length > 0 || missing.length > 0) {
      throw new Error(
        [
          ...missing.map((t) => `dynamic parameter ${t} has no @OptionsFor provider`),
          ...unknown.map((t) => `@OptionsFor('${t}') names no dynamic parameter of the manifest`),
        ].join('; '),
      );
    }
  }

  get(node: string, param: string): OptionsProvider | undefined {
    return this.providers.get(`${node}#${param}`);
  }
}

const reply = (payload: Message<'options.reply.v1'>['payload']): Message<'options.reply.v1'> => ({
  id: crypto.randomUUID(),
  type: 'options.reply',
  version: 1,
  occurredAt: new Date().toISOString(),
  payload,
});

/** Token failures that tell the user what to do; anything else is `unavailable`. */
const TOKEN_ERRORS: Record<string, 'not_connected' | 'revoked'> = {
  token_not_connected: 'not_connected',
  token_revoked: 'revoked',
};

/** The controller answering `options.request.v1` on the connector's queue. */
export function optionsController(queue: string) {
  @Controller()
  class OptionsController {
    readonly logger = new Logger('Options');

    constructor(
      readonly registry: OptionsRegistry,
      readonly tokens: TokenClient,
      readonly messaging: MessagingClient,
      @Inject(CONNECTOR_MANIFEST) readonly manifest: ConnectorManifest,
    ) {}

    @OnRequest(queue, 'options.request.v1')
    async options(
      @Payload() message: Message<'options.request.v1'>,
      @Ctx() ctx: RmqContext,
    ): Promise<Message<'options.reply.v1'>> {
      const { userId, node, param, values } = message.payload;
      // Only core asks: anyone else could have a user's data fetched with their token.
      const publisher = this.messaging.publisherOf(ctx.getMessage());
      if (publisher !== CORE_BROKER_USER) {
        this.logger.warn(`${publisher ?? 'an unknown publisher'} asked for options`);
        return reply({ status: 'error', code: 'unavailable' });
      }
      const provider = this.registry.get(node, param);
      if (!provider) return reply({ status: 'error', code: 'unavailable' });

      let token: string | null = null;
      if (this.manifest.auth.type !== 'none') {
        try {
          token = await this.tokens.forUser(userId);
        } catch (error) {
          const code = error instanceof MessageFailure ? TOKEN_ERRORS[error.code] : undefined;
          return reply({ status: 'error', code: code ?? 'unavailable' });
        }
      }
      try {
        const options = await provider({ userId, token, values });
        if (options.length > MAX_PARAM_OPTIONS) {
          this.logger.warn(
            `${node}#${param}: ${options.length} options, first ${MAX_PARAM_OPTIONS} sent`,
          );
        }
        const answer = reply({ status: 'ok', options: options.slice(0, MAX_PARAM_OPTIONS) });
        if (parseMessage('options.reply.v1', answer).ok) return answer;
        this.logger.warn(`${node}#${param}: provider returned invalid options`);
        return reply({ status: 'error', code: 'unavailable' });
      } catch (error) {
        // The name only: a provider's error message may quote the service's response.
        this.logger.warn(`${node}#${param}: provider failed (${(error as Error).name})`);
        return reply({ status: 'error', code: 'unavailable' });
      }
    }
  }
  return OptionsController;
}
