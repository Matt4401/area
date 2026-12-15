import { ReactionError } from '@area/connector-kit';
import type { KeyValues } from '@area/contracts';

const bad = (message: string) => new ReactionError('invalid_parameter', message, false);

// Parameters may come from earlier nodes (`{{ trigger.title }}`): check them before they build a path.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;

/** `owner/repo`, split and checked; `.` and `..` would walk out of the repository path. */
export function repositoryOf(params: KeyValues): { owner: string; repo: string; full: string } {
  const value = params.repository;
  const [owner, repo, ...rest] = typeof value === 'string' ? value.split('/') : [];
  if (!owner || !repo || rest.length > 0 || !OWNER.test(owner) || !REPO.test(repo)) {
    throw bad('repository must look like owner/name');
  }
  return { owner, repo, full: `${owner}/${repo}` };
}

/** An issue or pull request number: a positive integer, or its text. */
export function numberOf(params: KeyValues, key: string): number {
  const value = params[key];
  const n = typeof value === 'string' && /^\d{1,9}$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) {
    throw bad(`${key} must be a positive whole number`);
  }
  return n;
}

/** A non-empty text of at most `max` characters. */
export function textOf(params: KeyValues, key: string, max: number): string {
  const value = params[key];
  if (typeof value !== 'string' || value.trim() === '') throw bad(`${key} is required`);
  if (value.length > max) {
    throw new ReactionError('content_too_long', `${key} is longer than ${max} characters`, false);
  }
  return value;
}
