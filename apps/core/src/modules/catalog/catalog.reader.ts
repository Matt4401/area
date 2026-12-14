import { Injectable } from '@nestjs/common';
import { ConfigService } from '@area/config';
import type { ConnectorManifest, NodeDescriptor } from '@area/contracts';
import { iconUrl } from './catalog.icons.ts';
import { CatalogRepository, type StoredService } from './catalog.repository.ts';

export interface CatalogService {
  /** Without its icon: see `iconUrl`. */
  readonly manifest: Omit<ConnectorManifest, 'icon'>;
  /** Where core serves its sanitized icon, or null. */
  readonly iconUrl: string | null;
  readonly available: boolean;
  readonly lastSeenAt: Date;
}

/**
 * Read-only view of the catalogue for other modules of core, e.g. workflow
 * save-time validation (ADR-0020). The only thing `catalog` exports.
 */
@Injectable()
export class CatalogReader {
  private readonly unavailableAfterMs: number;

  constructor(
    private readonly repository: CatalogRepository,
    config: ConfigService,
  ) {
    this.unavailableAfterMs = config.getOrThrow<number>('CATALOG_UNAVAILABLE_AFTER_MS');
  }

  /** Every known service, sorted by name. */
  async services(now = new Date()): Promise<CatalogService[]> {
    return (await this.repository.all()).map((row) => this.toService(row, now));
  }

  /** One service by name, or undefined if no connector ever published it. */
  async service(name: string, now = new Date()): Promise<CatalogService | undefined> {
    const row = await this.repository.byName(name);
    return row && this.toService(row, now);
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
    return row !== undefined && this.toService(row, now).available;
  }

  /** A service's sanitized icon, if `hash` is its current one. */
  async icon(service: string, hash: string): Promise<string | undefined> {
    const row = await this.repository.byName(service);
    return row?.iconHash === hash ? (row.iconSvg ?? undefined) : undefined;
  }

  private toService(row: StoredService, now: Date): CatalogService {
    return {
      manifest: row.manifest,
      iconUrl: row.iconHash === null ? null : iconUrl(row.name, row.iconHash),
      lastSeenAt: row.lastSeenAt,
      available: now.getTime() - row.lastSeenAt.getTime() <= this.unavailableAfterMs,
    };
  }
}
