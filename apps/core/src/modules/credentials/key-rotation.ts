import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConnectionsRepository } from './connections.repository.ts';

/**
 * Moves every stored token to the current key after a rotation (ADR-0023): add a key version,
 * restart, and remove the old version once the log says no row uses it. Runs in the
 * background at startup; several instances share the rows.
 */
@Injectable()
export class KeyRotation implements OnApplicationBootstrap {
  private readonly logger = new Logger('KeyRotation');

  constructor(private readonly connections: ConnectionsRepository) {}

  onApplicationBootstrap(): void {
    void this.run().catch((error: unknown) =>
      this.logger.error(`re-encryption stopped: ${(error as Error).message}`),
    );
  }

  /** Re-encrypts until no row is left on an older key; returns how many it moved. */
  async run(): Promise<number> {
    let moved = 0;
    for (let batch = await this.connections.reencryptStale(); batch > 0;) {
      moved += batch;
      batch = await this.connections.reencryptStale();
    }
    if (moved > 0) this.logger.log(`${moved} connections re-encrypted under the current key`);
    const left = await this.connections.countStale();
    // Rows another instance holds; they move when it commits.
    if (left > 0) this.logger.log(`${left} connections still on an older key`);
    return moved;
  }
}
