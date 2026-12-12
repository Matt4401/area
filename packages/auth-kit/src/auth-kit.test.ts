import 'reflect-metadata';
import { Controller, Get, Injectable, Module, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AuthGuard,
  AuthKitModule,
  type Authenticator,
  CurrentUser,
  type Principal,
  Public,
  type RequestHeaders,
} from './index.ts';

const ADA: Principal = { userId: '0b5f2c1e-8d4e-4c55-9b1a-3f0c2d7e6a10' };

/** Accepts `Bearer good` or the cookie `session=good`, as an adapter would accept a session. */
@Injectable()
class StubAuthenticator implements Authenticator {
  readonly authenticate = vi.fn(async (headers: RequestHeaders) =>
    headers.authorization === 'Bearer good' || headers.cookie === 'session=good' ? ADA : null,
  );
}

@Module({ providers: [StubAuthenticator], exports: [StubAuthenticator] })
class StubIdentityModule {}

@Controller('workflows')
class WorkflowsController {
  @Get()
  list(@CurrentUser() user: Principal) {
    return user;
  }

  @Public()
  @Get('count')
  count() {
    return { count: 0 };
  }

  @Public()
  @Get('misused')
  misused(@CurrentUser() user: Principal) {
    return user;
  }
}

@Public()
@Controller('about')
class AboutController {
  @Get()
  about() {
    return { name: 'AREA' };
  }
}

let app: NestFastifyApplication;
let stub: StubAuthenticator;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthKitModule.forRoot({ imports: [StubIdentityModule], authenticator: StubAuthenticator }),
    ],
    controllers: [WorkflowsController, AboutController],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  stub = app.get(StubAuthenticator);
});

afterAll(async () => {
  await app?.close();
});

// Block body: a function returned from beforeEach would run as a cleanup hook.
beforeEach(() => {
  stub.authenticate.mockClear();
});

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers });

describe('protected routes', () => {
  test('refuse a request without credentials with 401', async () => {
    const res = await get('/workflows');
    expect(res.statusCode).toBe(401);
    expect(stub.authenticate).toHaveBeenCalledOnce();
  });

  test('refuse credentials the authenticator rejects with 401', async () => {
    expect((await get('/workflows', { authorization: 'Bearer forged' })).statusCode).toBe(401);
  });

  test('give @CurrentUser() the principal of a Bearer token or a cookie', async () => {
    const cases: Record<string, string>[] = [
      { authorization: 'Bearer good' },
      { cookie: 'session=good' },
    ];
    for (const headers of cases) {
      const res = await get('/workflows', headers);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual(ADA);
    }
  });
});

describe('@Public()', () => {
  test('opens one route without calling the authenticator', async () => {
    const res = await get('/workflows/count');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ count: 0 });
    expect(stub.authenticate).not.toHaveBeenCalled();
  });

  test('on a controller opens all its routes', async () => {
    expect((await get('/about')).statusCode).toBe(200);
    expect(stub.authenticate).not.toHaveBeenCalled();
  });

  test('with @CurrentUser() is a programming error (500), never a silent anonymous user', async () => {
    expect((await get('/workflows/misused', { authorization: 'Bearer good' })).statusCode).toBe(
      500,
    );
  });
});

test('the guard lets non-HTTP handlers (broker consumers) through without a session', async () => {
  const authenticate = vi.fn();
  const guard = new AuthGuard(new Reflector(), { authenticate });
  const rpc = { getType: () => 'rpc' } as unknown as ExecutionContext;
  await expect(guard.canActivate(rpc)).resolves.toBe(true);
  expect(authenticate).not.toHaveBeenCalled();
});
