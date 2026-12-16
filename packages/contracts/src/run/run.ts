import { z } from 'zod';

export const runStatuses = ['running', 'succeeded', 'failed'] as const;
export const runStatus = z.enum(runStatuses);
export type RunStatus = z.infer<typeof runStatus>;

/**
 * How an attempt started (ADR-0024): the first one from the trigger event, the others from a
 * re-run of every node (`all`) or of the failed part only (`failed`).
 */
export const attemptModes = ['initial', 'all', 'failed'] as const;
export const attemptMode = z.enum(attemptModes);
export type AttemptMode = z.infer<typeof attemptMode>;
