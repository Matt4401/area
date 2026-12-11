import { z } from 'zod';

/** Prefix of a service's broker variables, e.g. `CORE` for `CORE_BROKER_URL`. */
export type BrokerEnvPrefix = Uppercase<string>;

const PREFIX = /^[A-Z][A-Z0-9_]*$/;

export const brokerUrlKey = <P extends BrokerEnvPrefix>(prefix: P) =>
  `${prefix}_BROKER_URL` as const;

/**
 * Variables a service needs to reach RabbitMQ, to spread into its config
 * schema (`packages/config`):
 *
 * ```ts
 * const coreEnv = z.object({ ...brokerEnv('CORE') });
 * ```
 *
 * | Variable              | Default |
 * | --------------------- | ------- |
 * | `<PREFIX>_BROKER_URL` | required, `amqp://<user>:<password>@rabbitmq:5672/area` |
 */
export function brokerEnv<P extends BrokerEnvPrefix>(prefix: P) {
  if (!PREFIX.test(prefix)) {
    throw new Error(`Invalid broker env prefix "${prefix}": use upper case, digits and _`);
  }
  return { [brokerUrlKey(prefix)]: z.url({ protocol: /^amqps?$/ }) } as {
    [K in ReturnType<typeof brokerUrlKey<P>>]: z.ZodURL;
  };
}
