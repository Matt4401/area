import { z } from 'zod';

/** A service's environment schema: an object whose keys are variable names. */
export type EnvSchema = z.ZodType<Record<string, unknown>>;

/** One variable that failed validation. Never carries the variable's value. */
export interface EnvProblem {
  readonly key: string;
  readonly reason: string;
}

const REDACTED = '[redacted]';

/** Thrown when the environment does not match the service's schema. */
export class EnvValidationError extends Error {
  override readonly name = 'EnvValidationError';
  readonly problems: readonly EnvProblem[];

  constructor(problems: readonly EnvProblem[]) {
    super(
      [
        'Invalid environment, the service cannot start:',
        ...problems.map(({ key, reason }) => `  - ${key}: ${reason}`),
      ].join('\n'),
    );
    this.problems = problems;
  }
}

/**
 * Validates `env` against `schema` and returns the typed, converted values.
 *
 * - Only the keys the schema declares are returned: a service never sees
 *   another service's variables through its config.
 * - An empty value counts as unset, so `KEY=` in a `.env` file falls back to
 *   the schema default or is reported as missing.
 * - On failure, every invalid key is reported at once, and no value appears
 *   in the error.
 */
export function validateEnv<S extends EnvSchema>(
  schema: S,
  env: Readonly<Record<string, unknown>>,
): z.output<S> {
  const input = withoutEmptyValues(env);
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }
  throw new EnvValidationError(toProblems(result.error.issues, input));
}

function withoutEmptyValues(env: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
}

function toProblems(
  issues: readonly z.core.$ZodIssue[],
  input: Readonly<Record<string, unknown>>,
): EnvProblem[] {
  const seen = new Set<string>();
  const problems: EnvProblem[] = [];
  for (const issue of issues) {
    const problem = toProblem(issue, input);
    const id = `${problem.key}\0${problem.reason}`;
    if (!seen.has(id)) {
      seen.add(id);
      problems.push(problem);
    }
  }
  return problems;
}

function toProblem(issue: z.core.$ZodIssue, input: Readonly<Record<string, unknown>>): EnvProblem {
  const [variable] = issue.path;
  if (variable === undefined) {
    return { key: '(environment)', reason: issue.message };
  }
  const key = issue.path.map(String).join('.');
  const value = input[String(variable)];
  if (value === undefined) {
    return { key, reason: 'missing' };
  }
  return { key, reason: `invalid (${redact(issue.message, value)})` };
}

// Zod's built-in messages never quote the input, but a custom message might.
function redact(message: string, value: unknown): string {
  return typeof value === 'string' ? message.replaceAll(value, REDACTED) : message;
}
