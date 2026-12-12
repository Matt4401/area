import { Injectable } from '@nestjs/common';
import type { ConnectorManifest, NodeDescriptor } from '@area/contracts';
import { CatalogRepository } from './catalog.repository.ts';

/** A connector missing this long is unavailable (three 30 s heartbeats, ADR-0020). */
export const UNAVAILABLE_AFTER_MS = 90_000;

export interface CatalogService {
  readonly manifest: ConnectorManifest;
  readonly available: boolean;
  readonly lastSeenAt: Date;
}

/**
 * Read-only view of the catalogue for other modules of core, e.g. workflow
 * save-time validation (ADR-0020). The only thing `catalog` exports.
 */
@Injectable()
export class CatalogReader {
  constructor(private readonly repository: CatalogRepository) {}

  /** Every known service, sorted by name. */
  async services(now = new Date()): Promise<CatalogService[]> {
    return (await this.repository.all()).map((row) => toService(row, now));
  }

  /** An Action or a REAction by id (`github.issue_opened`), with its kind and service. */
  async node(
    ref: string,
  ): Promise<{ kind: 'action' | 'reaction'; node: NodeDescriptor; service: string } | undefined> {
    const service = ref.split('.')[0] ?? '';
    const row = await this.repository.byName(service);
    if (!row) return undefined;
    const action = row.manifest.actions.find((node) => node.id === ref);
    if (action) return { kind: 'action', node: action, service };
    const reaction = row.manifest.reactions.find((node) => node.id === ref);
    return reaction && { kind: 'reaction', node: reaction, service };
  }

  /** False for an unknown service or one not heard from recently. */
  async isAvailable(service: string, now = new Date()): Promise<boolean> {
    const row = await this.repository.byName(service);
    return row !== undefined && toService(row, now).available;
  }
}

function toService(
  row: { manifest: ConnectorManifest; lastSeenAt: Date },
  now: Date,
): CatalogService {
  return {
    manifest: row.manifest,
    lastSeenAt: row.lastSeenAt,
    available: now.getTime() - row.lastSeenAt.getTime() <= UNAVAILABLE_AFTER_MS,
  };
}
