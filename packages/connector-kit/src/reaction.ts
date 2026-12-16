import { AsyncLocalStorage } from 'node:async_hooks';
import { JOB_LOG_LINES_MAX, type Message, scrubLogLine } from '@area/contracts';
import type { Db } from '@area/db';
import { CORE_QUEUES, enqueue } from '@area/messaging';
import { jobResults } from '@area/messaging/tables';
import { and, eq, lt } from 'drizzle-orm';

type Job = Message<'reaction.job.v1'>['payload'];
type JobResult = Message<'job.result.v1'>;
type JobFailure = Extract<JobResult['payload'], { status: 'failed' }>['error'];
type JobData = Extract<JobResult['payload'], { status: 'succeeded' }>['data'];

/** The debug lines of the job running in this async context; none outside a `debug` job. */
const debugLines = new AsyncLocalStorage<string[]>();

/**
 * Adds a line to the debug log of the job being run, when its attempt asked for one (#230): the
 * target endpoint and HTTP status of a third-party call, say. A no-op otherwise, so a client can
 * call it on every request. Lines are scrubbed of credential-shaped text and capped; still, never
 * pass a token, a header or a response body.
 */
export function jobLog(line: string): void {
  const lines = debugLines.getStore();
  if (lines && lines.length < JOB_LOG_LINES_MAX) lines.push(scrubLogLine(line));
}

/** Rows older than this are deleted when a job is claimed. */
const RETENTION_MS = 7 * 24 * 3_600_000;

/** A failure a reaction reports itself: its code and whether core may retry it. */
export class ReactionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/**
 * Turns whatever a reaction threw into the `error` of a failed result.
 * Transient (`retryable`): timeouts, network errors, HTTP 408, 425, 429 and 5xx.
 * Permanent: other 4xx and anything unknown, since a half-done call may already
 * have had its effect. Only a code and a fixed message leave: never a stack
 * or a third-party body (ADR-0008).
 */
export function classifyError(err: unknown): JobFailure {
  if (err instanceof ReactionError) {
    return { code: err.code, message: err.message.slice(0, 500), retryable: err.retryable };
  }
  const e = err as {
    name?: string;
    code?: string;
    status?: number;
    statusCode?: number;
    cause?: { code?: string };
  };
  const status = e?.status ?? e?.statusCode;
  if (typeof status === 'number') {
    if (status === 429) return fail('rate_limited', 'the service is rate limiting us', true);
    if (status === 408 || status === 425 || status >= 500) {
      return fail('upstream_unavailable', `the service answered ${status}`, true);
    }
    return fail('upstream_rejected', `the service answered ${status}`, false);
  }
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return fail('timeout', 'the service did not answer in time', true);
  }
  if (NETWORK_CODES.has(e?.code ?? '') || NETWORK_CODES.has(e?.cause?.code ?? '')) {
    return fail('network_error', 'the service could not be reached', true);
  }
  return fail('unexpected', 'the reaction failed unexpectedly', false);
}

const fail = (code: string, message: string, retryable: boolean): JobFailure => ({
  code,
  message,
  retryable,
});

const resultMessage = (
  job: Job,
  startedAt: Date,
  outcome: { status: 'succeeded'; data: JobData } | { status: 'failed'; error: JobFailure },
  logs?: string[],
): JobResult => ({
  id: crypto.randomUUID(),
  type: 'job.result',
  version: 1,
  occurredAt: new Date().toISOString(),
  payload: {
    runId: job.runId,
    attempt: job.attempt,
    try: job.try,
    nodeId: job.nodeId,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    ...(logs ? { logs } : {}),
    ...outcome,
  },
});

/**
 * Runs one REAction job at most once per `runId + attempt + nodeId + try`
 * (ADR-0024) and reports the result to core through the outbox.
 *
 * - A claim row is committed *before* `run`, so a restart cannot run it twice.
 * - A redelivery after the result was stored publishes it again (new message
 *   id; core ignores a duplicate try). One that finds the claim still
 *   `running` publishes a non-retryable `interrupted` failure instead of
 *   running: the effect may have happened, and the engine is never left waiting.
 * - `run` returns the node's data or throws; `classifyError` reports the throw.
 *
 * Returns normally in every case, so the broker message is acked after
 * processing and core alone decides on retries (ADR-0008).
 */
export async function handleReactionJob(
  db: Db,
  job: Job,
  run: (job: Job) => Promise<JobData>,
): Promise<void> {
  const key = { runId: job.runId, attempt: job.attempt, nodeId: job.nodeId, try: job.try };
  const sameJob = and(
    eq(jobResults.runId, key.runId),
    eq(jobResults.attempt, key.attempt),
    eq(jobResults.nodeId, key.nodeId),
    eq(jobResults.try, key.try),
  );

  // shortcut: purged here on each claim, not by the relay; move it there if the table gets large.
  await db.delete(jobResults).where(lt(jobResults.createdAt, new Date(Date.now() - RETENTION_MS)));
  const claimed = await db
    .insert(jobResults)
    .values(key)
    .onConflictDoNothing()
    .returning({ runId: jobResults.runId });

  if (claimed.length === 0) {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(jobResults).where(sameJob).for('update');
      if (!row) return;
      let result = row.result as JobResult | null;
      if (row.status === 'running' || !result) {
        result = resultMessage(job, row.createdAt, {
          status: 'failed',
          error: fail(
            'interrupted',
            'the connector restarted during this job; its effect is unknown',
            false,
          ),
        });
        await tx.update(jobResults).set({ status: 'done', result }).where(sameJob);
      }
      await enqueue(tx, CORE_QUEUES.engine, {
        ...result,
        id: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      });
    });
    return;
  }

  const startedAt = new Date();
  // A `debug` job collects the lines `jobLog` writes while it runs, in this async context only.
  const lines = job.debug ? [`${job.reaction} try ${job.try}`] : undefined;
  const execute = () => run(job);
  const outcome = await (lines ? debugLines.run(lines, execute) : execute()).then(
    (data) => ({ status: 'succeeded' as const, data }),
    (err: unknown) => ({ status: 'failed' as const, error: classifyError(err) }),
  );
  if (lines) {
    const ms = Date.now() - startedAt.getTime();
    const end =
      outcome.status === 'succeeded'
        ? `succeeded in ${ms} ms`
        : `failed in ${ms} ms: ${outcome.error.code}, ${outcome.error.retryable ? 'retryable' : 'not retryable'}`;
    lines.splice(JOB_LOG_LINES_MAX - 1);
    lines.push(end);
  }
  const result = resultMessage(job, startedAt, outcome, lines);
  await db.transaction(async (tx) => {
    // No row updated: a redelivery already reported `interrupted`; do not send a second result.
    const stored = await tx
      .update(jobResults)
      .set({ status: 'done', result })
      .where(and(sameJob, eq(jobResults.status, 'running')))
      .returning({ runId: jobResults.runId });
    if (stored.length > 0) await enqueue(tx, CORE_QUEUES.engine, result);
  });
}
