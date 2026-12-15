import { describe, expect, test } from 'vitest';
import { classifyError, ReactionError } from './reaction.ts';

const http = (status: number) => Object.assign(new Error('boom'), { status });

describe('classifyError', () => {
  test.each([500, 502, 503, 429, 408, 425])('HTTP %i is retryable', (status) => {
    expect(classifyError(http(status)).retryable).toBe(true);
  });
  test.each([400, 401, 403, 404, 422])('HTTP %i is permanent', (status) => {
    expect(classifyError(http(status)).retryable).toBe(false);
  });
  test('429 is rate_limited', () => {
    expect(classifyError(http(429)).code).toBe('rate_limited');
  });
  test('timeouts and network errors are retryable', () => {
    const timeout = Object.assign(new Error(), { name: 'TimeoutError' });
    const reset = new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
    expect(classifyError(timeout)).toMatchObject({ code: 'timeout', retryable: true });
    expect(classifyError(reset)).toMatchObject({ code: 'network_error', retryable: true });
  });
  test('an unknown error is permanent and leaks nothing', () => {
    const failure = classifyError(new Error('token abc123 rejected'));
    expect(failure).toEqual({
      code: 'unexpected',
      message: 'the reaction failed unexpectedly',
      retryable: false,
    });
  });
  test('a ReactionError keeps its code and retryable flag', () => {
    expect(classifyError(new ReactionError('quota_exceeded', 'daily quota', true))).toEqual({
      code: 'quota_exceeded',
      message: 'daily quota',
      retryable: true,
    });
  });
});
