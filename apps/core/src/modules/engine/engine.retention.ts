import { Injectable } from '@nestjs/common';
import { ConfigService } from '@area/config';
import { type Db, InjectDb } from '@area/db';
import { sql } from 'drizzle-orm';

const DAY_MS = 86_400_000;
/** Rows touched per statement, so a backlog drains in short transactions. */
const BATCH = 1_000;

export interface PurgeCounts {
  payloads: number;
  runs: number;
  versions: number;
}

/**
 * Retention of run data (ADR-0024): payloads go after RUN_PAYLOAD_RETENTION_DAYS, whole runs after
 * RUN_RETENTION_DAYS, both counted from the end of the run (a running run is never touched).
 * Every step is idempotent, so the job may run in several core instances at once.
 */
@Injectable()
export class EngineRetention {
  private readonly payloadDays: number;
  private readonly runDays: number;

  constructor(
    @InjectDb('engine') private readonly db: Db,
    config: ConfigService,
  ) {
    this.payloadDays = config.getOrThrow<number>('RUN_PAYLOAD_RETENTION_DAYS');
    this.runDays = config.getOrThrow<number>('RUN_RETENTION_DAYS');
  }

  async purge(now = new Date()): Promise<PurgeCounts> {
    const payloadCutoff = new Date(now.getTime() - this.payloadDays * DAY_MS);
    const runCutoff = new Date(now.getTime() - this.runDays * DAY_MS);

    const payloads =
      (await this.batched(sql`
        update node_results set input = null, output = null, logs = null, purged_at = ${now}
        where (run_id, attempt, node_id) in (
          select n.run_id, n.attempt, n.node_id from node_results n
          join runs r on r.id = n.run_id
          where n.purged_at is null and r.finished_at < ${payloadCutoff}
            -- A row that never held a payload (skipped, canceled, a failure with no output) is
            -- left unmarked, so the API never reports purged what was never stored (#300).
            and (n.input is not null or n.output is not null or n.logs is not null)
          limit ${BATCH}) returning 1`)) +
      (await this.batched(sql`
        update runs set trigger = null, purged_at = ${now}
        where id in (select id from runs
          where purged_at is null and finished_at < ${payloadCutoff} limit ${BATCH}) returning 1`));
    // Attempts, node results and tries go with the run (ON DELETE CASCADE).
    const deleted = await this.batched(sql`
      delete from runs
      where id in (select id from runs where finished_at < ${runCutoff} limit ${BATCH}) returning 1`);
    // SKIP LOCKED passes over a version a starting run holds (see EngineRepository.createRun).
    const versions = await this.batched(sql`
      delete from workflow_versions v
      where (v.workflow_id, v.version) in (
        select w.workflow_id, w.version from workflow_versions w
        where not exists (select 1 from runs r where r.workflow_id = w.workflow_id and r.version = w.version)
          -- A re-run with useCurrentVersion runs another version than its run's (#229).
          and not exists (select 1 from run_attempts a join runs r on r.id = a.run_id
            where r.workflow_id = w.workflow_id and a.version = w.version)
        for update skip locked limit ${BATCH}) returning 1`);

    return { payloads, runs: deleted, versions };
  }

  /** Repeats a statement limited to BATCH rows until it touches fewer; returns the total. */
  private async batched(statement: ReturnType<typeof sql>): Promise<number> {
    let total = 0;
    for (;;) {
      const { rows } = await this.db.execute<Record<string, number>>(statement);
      total += rows.length;
      if (rows.length < BATCH) return total;
    }
  }
}
