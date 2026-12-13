import { Injectable } from '@nestjs/common';
import type { ConnectorManifest } from '@area/contracts';
import { type Db, type DbTransaction, InjectDb } from '@area/db';
import { and, asc, eq, lt, sql } from 'drizzle-orm';
import { iconHash, sanitizeIcon } from './catalog.icons.ts';
import { services } from './catalog.schema.ts';

export type StoredService = typeof services.$inferSelect;

@Injectable()
export class CatalogRepository {
  constructor(@InjectDb('catalog') readonly db: Db) {}

  /**
   * Stores `manifest` as the service's current one, unless a newer one is
   * already stored. Returns whether it was stored.
   */
  async saveManifest(
    tx: Db | DbTransaction,
    manifest: ConnectorManifest,
    publishedAt: Date,
  ): Promise<boolean> {
    const now = new Date();
    const { icon, ...rest } = manifest;
    const iconSvg = icon === undefined ? null : sanitizeIcon(icon);
    const row = {
      name: manifest.name,
      version: manifest.version,
      manifest: rest,
      iconSvg,
      iconHash: iconSvg === null ? null : iconHash(iconSvg),
      publishedAt,
    };
    const saved = await tx
      .insert(services)
      .values({ ...row, receivedAt: now, lastSeenAt: now })
      .onConflictDoUpdate({
        target: services.name,
        set: { ...row, receivedAt: now, lastSeenAt: now },
        setWhere: sql`${services.publishedAt} <= ${publishedAt}`,
      })
      .returning({ name: services.name });
    return saved.length > 0;
  }

  /** Records that `name` is alive; returns false for a service with no manifest yet. */
  async touch(name: string, at: Date): Promise<boolean> {
    const touched = await this.db
      .update(services)
      .set({ lastSeenAt: at })
      .where(and(eq(services.name, name), lt(services.lastSeenAt, at)))
      .returning({ name: services.name });
    return touched.length > 0 || (await this.byName(name)) !== undefined;
  }

  async all(): Promise<StoredService[]> {
    return this.db.select().from(services).orderBy(asc(services.name));
  }

  async byName(name: string): Promise<StoredService | undefined> {
    const [row] = await this.db.select().from(services).where(eq(services.name, name));
    return row;
  }
}
