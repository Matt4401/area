import { afterEach, expect, test, vi } from 'vitest';
import type { ConfigService } from '@area/config';
import type { SchedulerRegistry } from '@nestjs/schedule';
import { HealthIndicatorService } from '@nestjs/terminus';
import { GOOGLE_DISCOVERY_URL, GoogleHealthIndicator } from './google.health.ts';
import { SchedulerHealthIndicator } from './scheduler.health.ts';

afterEach(() => vi.unstubAllGlobals());

const registry = (...active: boolean[]) =>
  ({
    getCronJobs: () => new Map(active.map((isActive, i) => [`job${i}`, { isActive }])),
  }) as unknown as SchedulerRegistry;

test('scheduler is up while every cron job runs, down when one is stopped', async () => {
  const health = new HealthIndicatorService();
  expect(await new SchedulerHealthIndicator(health, registry(true, true)).check()).toEqual({
    scheduler: { status: 'up', jobs: 2 },
  });
  expect(await new SchedulerHealthIndicator(health, registry(true, false)).check()).toEqual({
    scheduler: { status: 'down', jobs: 2, message: 'stopped' },
  });
});

const config = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;
const google = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };

test('google is not checked when Google sign-in is not configured', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const indicator = new GoogleHealthIndicator(new HealthIndicatorService(), config({}));
  expect(await indicator.check()).toEqual({ google: { status: 'up', configured: false } });
  expect(fetch).not.toHaveBeenCalled();
});

test('google reads the discovery document, and caches the answer', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  const indicator = new GoogleHealthIndicator(new HealthIndicatorService(), config(google));
  expect(await indicator.check()).toMatchObject({ google: { status: 'up', configured: true } });
  expect(await indicator.check()).toMatchObject({ google: { cachedResponse: true } });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(GOOGLE_DISCOVERY_URL, expect.anything());
});

test('google only degrades when unreachable, and hides the error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND secret')));
  const indicator = new GoogleHealthIndicator(new HealthIndicatorService(), config(google));
  expect(await indicator.check()).toMatchObject({
    google: { status: 'degraded', configured: true, message: 'unreachable' },
  });
});

test('google gives up after 500 ms', async () => {
  // Never answers, unless the timeout aborts it.
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    ),
  );
  const indicator = new GoogleHealthIndicator(new HealthIndicatorService(), config(google));
  const start = performance.now();
  expect(await indicator.check()).toMatchObject({ google: { status: 'degraded' } });
  expect(performance.now() - start).toBeLessThan(1000);
});
