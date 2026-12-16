import { z } from 'zod';

// Connector manifest (ADR-0020, apps/docs/src/reference/about-json.md): what a
// connector offers, published at startup and served to clients in about.json.

/** A user-facing text: English required, French optional; clients fall back to `en`. */
export const translatedText = z.strictObject({
  en: z.string().trim().min(1),
  fr: z.string().trim().min(1).optional(),
});
export type TranslatedText = z.infer<typeof translatedText>;

/** Service id, also the suffix of its broker user `connector-<name>`. */
export const serviceName = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

/** Name of a parameter or an output, as referenced in workflows (`{{ trigger.title }}`). */
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/);

const common = {
  key,
  label: translatedText,
  description: translatedText.optional(),
  /** Default `true`. */
  required: z.boolean().optional(),
};

const stringParam = z.strictObject({
  ...common,
  type: z.literal('string'),
  minLength: z.int().min(0).optional(),
  maxLength: z.int().min(1).optional(),
  pattern: z.string().min(1).optional(),
  placeholder: translatedText.optional(),
  default: z.string().optional(),
});

const textParam = z.strictObject({
  ...common,
  type: z.literal('text'),
  maxLength: z.int().min(1).optional(),
  placeholder: translatedText.optional(),
  default: z.string().optional(),
});

const numberParam = z.strictObject({
  ...common,
  type: z.literal('number'),
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().optional(),
  default: z.number().optional(),
});

const booleanParam = z.strictObject({
  ...common,
  type: z.literal('boolean'),
  default: z.boolean().optional(),
});

const selectOption = z.strictObject({ value: z.string().min(1), label: translatedText });

/** Fixed choices declared in the manifest. */
const staticSelectParam = z.strictObject({
  ...common,
  type: z.literal('select'),
  multiple: z.boolean().optional(),
  options: z.array(selectOption).min(1),
});

/** Choices read from the user's account when the form opens (issue #170). */
const dynamicSelectParam = z.strictObject({
  ...common,
  type: z.literal('select'),
  multiple: z.boolean().optional(),
  source: z.literal('dynamic'),
  /** Keys of other parameters of the node whose values the connector needs. */
  dependsOn: z.array(key).min(1).optional(),
});

const datetimeParam = z.strictObject({
  ...common,
  type: z.literal('datetime'),
  default: z.iso.datetime().optional(),
});

/** A duration in seconds. */
const durationParam = z.strictObject({
  ...common,
  type: z.literal('duration'),
  min: z.int().min(0).optional(),
  max: z.int().min(1).optional(),
  default: z.int().min(0).optional(),
});

/** A parameter the user fills in; `type` picks the widget and the check of its value. */
export const paramDescriptor = z.union([
  stringParam,
  textParam,
  numberParam,
  booleanParam,
  staticSelectParam,
  dynamicSelectParam,
  datetimeParam,
  durationParam,
]);
export type ParamDescriptor = z.infer<typeof paramDescriptor>;
export const paramTypes = [
  'string',
  'text',
  'number',
  'boolean',
  'select',
  'datetime',
  'duration',
] as const;
export type ParamType = (typeof paramTypes)[number];

/** A key a node may publish to later nodes. */
export const outputDescriptor = z.strictObject({
  key,
  type: z.enum(['string', 'number', 'boolean', 'datetime']),
  label: translatedText,
});
export type OutputDescriptor = z.infer<typeof outputDescriptor>;

/** An Action or a REAction. */
export const nodeDescriptor = z.strictObject({
  /** `<service>.<name>`, e.g. `github.issue_opened`. */
  id: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/),
  label: translatedText,
  description: translatedText,
  /** Announces that the node will be removed: not offered for new workflows. */
  deprecated: z.boolean().optional(),
  params: z.array(paramDescriptor),
  /** Every node declares what it may publish; empty when nothing. */
  outputs: z.array(outputDescriptor),
});
export type NodeDescriptor = z.infer<typeof nodeDescriptor>;

/** Shortest poll interval an Action may declare: about 120 requests an hour per trigger (ADR-0025). */
export const MIN_POLL_INTERVAL_SECONDS = 30;
/** Longest one: a trigger is polled at least once a day. */
export const MAX_POLL_INTERVAL_SECONDS = 86_400;
/** Interval of an Action that declares none. */
export const DEFAULT_POLL_INTERVAL_SECONDS = 60;

/** An Action: a node the scheduler polls (ADR-0025). */
export const actionDescriptor = nodeDescriptor.extend({
  /**
   * How often the scheduler polls a trigger of this Action, in seconds. Defaults to
   * `DEFAULT_POLL_INTERVAL_SECONDS`; no workflow overrides it at the MVP.
   */
  pollIntervalSeconds: z
    .int()
    .min(MIN_POLL_INTERVAL_SECONDS)
    .max(MAX_POLL_INTERVAL_SECONDS)
    .optional(),
});
export type ActionDescriptor = z.infer<typeof actionDescriptor>;

/** The interval the scheduler uses for `action`. */
export const pollIntervalSeconds = (action: Pick<ActionDescriptor, 'pollIntervalSeconds'>) =>
  action.pollIntervalSeconds ?? DEFAULT_POLL_INTERVAL_SECONDS;

// Contracts also run in browsers: no Buffer.
const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

/** Largest icon accepted, in bytes of UTF-8 SVG. */
export const MAX_ICON_BYTES = 16 * 1024;

/** Fields a service has both in its manifest and in about.json. */
export const serviceFields = {
  schemaVersion: z.literal(1),
  name: serviceName,
  /** Version of the connector (semver). */
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  displayName: translatedText,
  description: translatedText,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** As clients see it in about.json; the manifest adds the OAuth2 endpoints. */
  auth: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('none') }),
    z.strictObject({ type: z.literal('oauth2'), scopes: z.array(z.string().min(1)) }),
  ]),
  actions: z.array(actionDescriptor),
  reactions: z.array(nodeDescriptor),
};

const duplicates = (values: readonly string[]) =>
  values.filter((value, i) => values.indexOf(value) !== i);

type ServiceShape = {
  name: string;
  actions: readonly NodeDescriptor[];
  reactions: readonly NodeDescriptor[];
};

/** Checks that do not fit a field: ids under the service, unique keys, valid `dependsOn`. */
export function checkService(service: ServiceShape, ctx: z.RefinementCtx): void {
  const nodes = [...service.actions, ...service.reactions];
  for (const id of duplicates(nodes.map((node) => node.id))) {
    ctx.addIssue({ code: 'custom', message: `duplicate node id ${id}`, path: ['actions'] });
  }
  for (const [list, items] of [
    ['actions', service.actions],
    ['reactions', service.reactions],
  ] as const) {
    items.forEach((node, n) => {
      const at = (...rest: (string | number)[]) => [list, n, ...rest];
      if (!node.id.startsWith(`${service.name}.`)) {
        ctx.addIssue({
          code: 'custom',
          message: `node id must start with "${service.name}."`,
          path: at('id'),
        });
      }
      const keys = node.params.map((param) => param.key);
      for (const k of duplicates(keys)) {
        ctx.addIssue({ code: 'custom', message: `duplicate param key ${k}`, path: at('params') });
      }
      for (const k of duplicates(node.outputs.map((output) => output.key))) {
        ctx.addIssue({ code: 'custom', message: `duplicate output key ${k}`, path: at('outputs') });
      }
      node.params.forEach((param, p) => {
        if (!('dependsOn' in param) || !param.dependsOn) return;
        for (const dep of param.dependsOn) {
          if (dep === param.key || !keys.includes(dep)) {
            ctx.addIssue({
              code: 'custom',
              message: `dependsOn names an unknown parameter: ${dep}`,
              path: at('params', p, 'dependsOn'),
            });
          }
        }
      });
    });
  }
}

const httpsUrl = z.url({ protocol: /^https$/ });

/**
 * How users connect the service (ADR-0023). For OAuth2, the endpoints core calls: core sends
 * the client secret only to hosts its `OAUTH_ALLOWED_HOSTS` lists. Not in about.json.
 */
export const manifestAuth = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('none') }),
  z.strictObject({
    type: z.literal('oauth2'),
    /** Sent as `scope`; providers that set permissions on the app (GitHub Apps) ignore it. */
    scopes: z.array(z.string().min(1)),
    authorizationUrl: httpsUrl,
    tokenUrl: httpsUrl,
    /** RFC 7009 endpoint, called on disconnect when present. */
    revocationUrl: httpsUrl.optional(),
    /**
     * Extra parameters of the authorization URL, from a closed list: Google only returns a
     * refresh token with `access_type=offline` (and again on reconnect with `prompt=consent`);
     * Discord reads the bot's `permissions` (a bit field) when the scopes include `bot`.
     * Never `state`, `redirect_uri`, `client_id` nor PKCE: core sets those.
     */
    authorizationParams: z
      .strictObject({
        access_type: z.string().min(1).optional(),
        prompt: z.string().min(1).optional(),
        permissions: z.string().regex(/^\d+$/).optional(),
      })
      .optional(),
  }),
]);
export type ManifestAuth = z.infer<typeof manifestAuth>;

/** What a connector offers, published as `manifest.v1` at every startup. */
export const connectorManifest = z
  .strictObject({
    ...serviceFields,
    auth: manifestAuth,
    /** SVG logo, sanitized and served by core. */
    icon: z
      .string()
      .refine((svg) => utf8Bytes(svg) <= MAX_ICON_BYTES, {
        message: `icon larger than ${MAX_ICON_BYTES} bytes`,
      })
      .refine((svg) => /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg), {
        message: 'icon must be an SVG document',
      })
      .optional(),
  })
  .superRefine(checkService);
export type ConnectorManifest = z.infer<typeof connectorManifest>;
