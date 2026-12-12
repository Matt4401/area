// The API's one error shape (#117), on a throwaway controller with core's global pipe and filter.
import 'reflect-metadata';
import {
  Body,
  Controller,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  ForbiddenException,
  Get,
  InternalServerErrorException,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { problemDetails } from '@area/contracts';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { PROBLEM_JSON, ProblemDetailsFilter } from './problem-details.filter.ts';

const SECRET = 'postgres://core:hunter2@db/core';

class SignUpDto extends createZodDto(
  z.object({ email: z.email(), age: z.int().min(13), tags: z.array(z.string()).max(2) }),
) {}

@Controller('t')
class TestController {
  @Post('validated')
  validated(@Body() body: SignUpDto) {
    return body;
  }

  @Get('coded')
  coded() {
    throw new ForbiddenException({ code: 'email_not_confirmed', message: 'Confirm it first' });
  }

  @Get('plain')
  plain() {
    throw new UnauthorizedException();
  }

  @Get('unavailable')
  unavailable() {
    throw new ServiceUnavailableException('Google sign-in is not configured');
  }

  @Get('library-500')
  library500() {
    throw new InternalServerErrorException(`connect failed: ${SECRET}`);
  }

  @Get('crash')
  crash() {
    throw new Error(`connect failed: ${SECRET}`);
  }
}

/** Middleware sees Node's raw response, not a Fastify reply: the filter must handle both. */
@Module({ controllers: [TestController] })
class TestModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(() => {
        throw new ForbiddenException({ code: 'foreign_origin', message: 'Refused' });
      })
      .forRoutes('t/guarded');
  }
}

let app: NestFastifyApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [TestModule],
    providers: [
      { provide: APP_PIPE, useClass: ZodValidationPipe },
      { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app?.close();
});

const call = async (method: 'GET' | 'POST', url: string, payload?: string | object) => {
  const res = await app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    ...(typeof payload === 'string' ? { headers: { 'content-type': 'application/json' } } : {}),
  });
  expect(res.headers['content-type']).toContain(PROBLEM_JSON);
  const body = res.json();
  expect(problemDetails.parse(body)).toEqual(body);
  return { status: res.statusCode, body };
};

describe('validation', () => {
  test('an invalid body gets 400 validation_failed with one entry per invalid field', async () => {
    const { status, body } = await call('POST', '/api/t/validated', {
      email: 'nope',
      age: 12,
      tags: ['a', 'b', 'c'],
    });
    expect(status).toBe(400);
    expect(body).toMatchObject({ type: 'about:blank', title: 'Bad Request', status: 400 });
    expect(body.code).toBe('validation_failed');
    expect(body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      'age',
      'email',
      'tags',
    ]);
  });

  test('a missing body is one error on the whole body', async () => {
    const { status, body } = await call('POST', '/api/t/validated');
    expect(status).toBe(400);
    expect(body.errors).toEqual([{ path: '', message: expect.any(String) }]);
  });

  test('malformed JSON gets 400 in the same shape, before Nest sees it', async () => {
    const { status, body } = await call('POST', '/api/t/validated', '{"email":');
    expect(status).toBe(400);
    expect(body.code).toBe('bad_request');
  });
});

describe('HTTP exceptions', () => {
  test('keep the code and message they were thrown with', async () => {
    expect(await call('GET', '/api/t/coded')).toEqual({
      status: 403,
      body: {
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        code: 'email_not_confirmed',
        detail: 'Confirm it first',
      },
    });
  });

  test('without a code, get one from their status', async () => {
    const { status, body } = await call('GET', '/api/t/plain');
    expect(status).toBe(401);
    expect(body.code).toBe('unauthorized');
  });

  test('a 503 keeps its message', async () => {
    const { body } = await call('GET', '/api/t/unavailable');
    expect(body).toMatchObject({
      code: 'service_unavailable',
      detail: 'Google sign-in is not configured',
    });
  });

  test('thrown by a middleware, take the same shape', async () => {
    const { status, body } = await call('GET', '/api/t/guarded');
    expect(status).toBe(403);
    expect(body).toMatchObject({ code: 'foreign_origin', detail: 'Refused' });
  });

  test('an unknown route gets 404 not_found', async () => {
    const { status, body } = await call('GET', '/api/nowhere');
    expect(status).toBe(404);
    expect(body.code).toBe('not_found');
  });
});

describe('unexpected errors', () => {
  test.each(['/api/t/crash', '/api/t/library-500'])(
    '%s gets a bare 500: no message, no stack',
    async (url) => {
      const { status, body } = await call('GET', url);
      expect(status).toBe(500);
      expect(body).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        code: 'internal_server_error',
      });
    },
  );
});
