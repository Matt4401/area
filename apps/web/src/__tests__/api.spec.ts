import { readFileSync } from 'node:fs';
import createClient from 'openapi-fetch';
import { describe, expect, it, vi } from 'vitest';
import { renderSchema, schemaPath } from '../../scripts/generate-api';
import { ApiError, api, unwrap } from '../api/client';
import type { paths } from '../api/schema';

const json = (status: number, body: unknown, type = 'application/json') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });

const clientReturning = (response: Response) =>
  createClient<paths>({ baseUrl: 'http://area.test', fetch: vi.fn(async () => response) });

describe('generated schema', () => {
  // CI gate: an API change in core without `pnpm --filter @area/web api:generate` fails here.
  it('is up to date with apps/core/openapi.json', async () => {
    expect(readFileSync(schemaPath, 'utf8')).toBe(await renderSchema());
  });

  it('rejects routes and fields core does not serve at typecheck', () => {
    const typeOnly = () => {
      // @ts-expect-error: not a route of core
      void api.GET('/api/does-not-exist');
      void api.GET('/api/auth/me').then(({ data }) => {
        // @ts-expect-error: not a field of the /api/auth/me response
        return data?.notAField;
      });
    };
    expect(typeOnly).toBeTypeOf('function');
  });
});

describe('unwrap', () => {
  it('returns the data of a successful call', async () => {
    const client = clientReturning(json(200, { status: 'ok' }));
    await expect(unwrap(client.GET('/api/ping'))).resolves.toEqual({ status: 'ok' });
  });

  it('throws a typed ApiError from a problem body', async () => {
    const problem = {
      type: 'about:blank',
      title: 'Unauthorized',
      status: 401,
      code: 'invalid_credentials',
      detail: 'Wrong email or password',
    };
    const client = clientReturning(json(401, problem, 'application/problem+json'));
    const error = await unwrap(
      client.POST('/api/auth/login', { body: { client: 'web', identifier: 'ada', password: 'x' } }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'invalid_credentials', problem });
  });

  it('keeps the status when the body is not a problem', async () => {
    const client = clientReturning(json(502, { oops: true }));
    const error = await unwrap(client.GET('/api/ping')).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: 'unknown', problem: undefined });
  });
});
