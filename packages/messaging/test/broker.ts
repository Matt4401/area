// RabbitMQ for integration tests (Testcontainers), provisioned by the same
// broker-bootstrap image as Docker Compose (ADR-0008).
import { fileURLToPath } from 'node:url';
import amqp from 'amqplib';
import { GenericContainer, Network, type StartedTestContainer, Wait } from 'testcontainers';

const IMAGE = 'rabbitmq:4.4.1-management-alpine'; // same tag as compose.yaml
const bootstrapDir = fileURLToPath(new URL('../../../infra/rabbitmq', import.meta.url));
const ADMIN = { user: 'area-admin', password: 'admin-pw' };

export interface TestBroker {
  readonly container: StartedTestContainer;
  /** URL of a user on the `area` vhost. */
  url(user: string, password: string): string;
  /** Reads (and removes) every message of a queue, as the administrator. */
  drain(queue: string): Promise<amqp.GetMessage[]>;
  /** Publishes a raw body to a queue, as the administrator (`area-admin`). */
  publishRaw(queue: string, body: unknown, options?: amqp.Options.Publish): Promise<void>;
  stop(): Promise<void>;
}

/** Starts RabbitMQ, then runs broker-bootstrap for one user and its queues. */
export async function startBroker(options: {
  user: string;
  password: string;
  queues: readonly string[];
  retryDelaysMs?: readonly number[];
}): Promise<TestBroker> {
  const network = await new Network().start();
  const container = await new GenericContainer(IMAGE)
    .withNetwork(network)
    .withNetworkAliases('rabbitmq')
    .withHostname('rabbitmq')
    .withEnvironment({ RABBITMQ_DEFAULT_USER: ADMIN.user, RABBITMQ_DEFAULT_PASS: ADMIN.password })
    .withExposedPorts(5672)
    .withWaitStrategy(Wait.forLogMessage(/Server startup complete/))
    .start();

  const image = await GenericContainer.fromDockerfile(bootstrapDir).build(
    'area/broker-bootstrap:test',
    { deleteOnExit: false },
  );
  const upper = options.user.toUpperCase().replaceAll('-', '_');
  await image
    .withNetwork(network)
    .withEnvironment({
      RABBITMQ_ADMIN_PASSWORD: ADMIN.password,
      AREA_BROKER_USERS: options.user,
      [`${upper}_BROKER_PASSWORD`]: options.password,
      [`${upper}_BROKER_QUEUES`]: options.queues.join(' '),
      ...(options.retryDelaysMs && { BROKER_RETRY_DELAYS_MS: options.retryDelaysMs.join(' ') }),
    })
    .withWaitStrategy(Wait.forOneShotStartup())
    .start();

  const url = (user: string, password: string) =>
    `amqp://${user}:${password}@${container.getHost()}:${container.getMappedPort(5672)}/area`;
  const admin = () => amqp.connect(url(ADMIN.user, ADMIN.password));

  return {
    container,
    url,
    async drain(queue) {
      const conn = await admin();
      try {
        const ch = await conn.createChannel();
        const out: amqp.GetMessage[] = [];
        for (
          let m = await ch.get(queue, { noAck: true });
          m;
          m = await ch.get(queue, { noAck: true })
        ) {
          out.push(m);
        }
        return out;
      } finally {
        await conn.close();
      }
    },
    async publishRaw(queue, body, options = {}) {
      const conn = await admin();
      try {
        const ch = await conn.createConfirmChannel();
        // A refused publish closes the channel; waitForConfirms alone never settles then.
        const closed = new Promise<never>((_, reject) => ch.once('error', reject));
        ch.sendToQueue(queue, Buffer.from(JSON.stringify(body)), { persistent: true, ...options });
        await Promise.race([ch.waitForConfirms(), closed]);
      } finally {
        await conn.close();
      }
    },
    async stop() {
      await container.stop();
      await network.stop();
    },
  };
}

/** Waits until `check` returns a truthy value. */
export async function until<T>(check: () => T | Promise<T>, ms = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A message envelope of `type`, version 1. */
export function envelope(type: string, payload: unknown) {
  return {
    id: crypto.randomUUID(),
    type,
    version: 1,
    occurredAt: new Date().toISOString(),
    payload,
  } as never;
}
