// Builds the broker-bootstrap image once, before the test files run in
// parallel: two concurrent builds of the same tag race, and one loses its image.
import { fileURLToPath } from 'node:url';
import { GenericContainer } from 'testcontainers';
import { BOOTSTRAP_IMAGE } from './broker.ts';

const bootstrapDir = fileURLToPath(new URL('../../../infra/rabbitmq', import.meta.url));

export default async function setup(): Promise<void> {
  await GenericContainer.fromDockerfile(bootstrapDir).build(BOOTSTRAP_IMAGE, {
    deleteOnExit: false,
  });
}
