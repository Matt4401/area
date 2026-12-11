import { type Message, type MessagePattern, parseMessage } from '@area/contracts';
import type { Db, DbTransaction } from '@area/db';
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { and, asc, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { MessagingClient, patternOf } from './client.ts';
import { outbox, processedMessages } from './tables.ts';

// Any Drizzle database or transaction: the outbox tables need no relations.
type Executor = Db | DbTransaction;

/** Patterns that may go through an outbox: never the token RPC (ADR-0008). */
const isOutboxPattern = (pattern: string) => !pattern.startsWith('token.');

/**
 * Writes `message` for `queue` in the caller's transaction, next to the change
 * it follows; the relay publishes it after the commit (ADR-0008).
 *
 * ```ts
 * await db.transaction(async (tx) => {
 *   await tx.insert(dedupKeys).values({ triggerId, eventKey });
 *   await enqueue(tx, 'core.engine', eventDetected);
 * });
 * ```
 */
export async function enqueue(
  tx: Executor,
  queue: string,
  message: Message<MessagePattern>,
): Promise<void> {
  const pattern = patternOf(message);
  if (!isOutboxPattern(pattern)) {
    throw new Error(`${pattern} never goes through the outbox`);
  }
  const parsed = parseMessage(pattern, message);
  if (!parsed.ok) throw new Error(`Refusing to enqueue ${pattern}: ${parsed.reason}`);
  await tx.insert(outbox).values({ id: message.id, queue, pattern, message: parsed.message });
}

/**
 * Runs `handle` once per message id: the id goes into the inbox in the same
 * transaction, and a message already there is skipped. Returns whether it ran.
 *
 * ```ts
 * await db.transaction((tx) => handleOnce(tx, message, async (tx) => { ... }));
 * ```
 */
export async function handleOnce<T extends Executor>(
  tx: T,
  message: { id: string },
  handle: (tx: T) => Promise<void>,
): Promise<boolean> {
  const inserted = await tx
    .insert(processedMessages)
    .values({ messageId: message.id })
    .onConflictDoNothing()
    .returning({ messageId: processedMessages.messageId });
  if (inserted.length === 0) return false;
  await handle(tx);
  return true;
}

export interface OutboxRelayOptions {
  /** Pause between two empty polls, in ms. Default 500. */
  readonly intervalMs?: number;
  /** Rows published per transaction. Default 100. */
  readonly batchSize?: number;
  /** Sent rows and inbox ids are deleted after this long, in ms. Default 7 days. */
  readonly retentionMs?: number;
}

/**
 * Publishes the outbox of one database (ADR-0008). Each batch is read with
 * `FOR UPDATE SKIP LOCKED`, so several replicas share the work and never
 * publish the same row at once, published with publisher confirms, then
 * marked sent in the same transaction. A crash before the commit publishes
 * the batch again: consumers skip the duplicates through their inbox.
 */
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('OutboxRelay');
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private readonly retentionMs: number;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = true;

  constructor(
    private readonly db: Db,
    private readonly messaging: MessagingClient,
    options: OutboxRelayOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? 500;
    this.batchSize = options.batchSize ?? 100;
    this.retentionMs = options.retentionMs ?? 7 * 24 * 3_600_000;
  }

  onApplicationBootstrap(): void {
    this.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /** Publishes one batch; returns how many rows were sent. */
  async relayOnce(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: outbox.id, queue: outbox.queue, message: outbox.message })
        .from(outbox)
        .where(isNull(outbox.sentAt))
        .orderBy(asc(outbox.createdAt))
        .limit(this.batchSize)
        .for('update', { skipLocked: true });
      for (const row of rows) {
        await this.messaging.publish(row.queue, row.message as Message<MessagePattern>);
      }
      if (rows.length > 0) {
        await tx
          .update(outbox)
          .set({ sentAt: new Date() })
          .where(
            inArray(
              outbox.id,
              rows.map((row) => row.id),
            ),
          );
      }
      return rows.length;
    });
  }

  /** Deletes sent outbox rows and inbox ids older than the retention. */
  async purge(): Promise<void> {
    const before = new Date(Date.now() - this.retentionMs);
    await this.db.delete(outbox).where(and(isNotNull(outbox.sentAt), lt(outbox.sentAt, before)));
    await this.db.delete(processedMessages).where(lt(processedMessages.processedAt, before));
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick().finally(() => (this.running = undefined));
    }, delayMs);
  }

  private async tick(): Promise<void> {
    let sent = 0;
    try {
      sent = await this.relayOnce();
      if (sent === 0) await this.purge();
    } catch (err) {
      // Broker or database down: the rows stay unsent and are tried again.
      this.logger.warn(`relay failed, retrying: ${(err as Error).message}`);
    }
    // A full batch means more may be waiting: go on at once.
    this.schedule(sent === this.batchSize ? 0 : this.intervalMs);
  }
}
