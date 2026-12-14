import { type ServerResponse, STATUS_CODES } from 'node:http';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ProblemDetails } from '@area/contracts';
import type { FastifyReply } from 'fastify';
import { ZodValidationException } from 'nestjs-zod';
import type { ZodError } from 'zod';

export const PROBLEM_JSON = 'application/problem+json';

const logger = new Logger('ProblemDetails');

/** `Too Many Requests` → `too_many_requests`: the code of an error that brings none. */
const codeOf = (status: number) =>
  (STATUS_CODES[status] ?? 'error').toLowerCase().replaceAll(/[^a-z0-9]+/g, '_');

const problem = (
  status: number,
  extra: {
    code?: string;
    detail?: string;
    errors?: ProblemDetails['errors'];
    workflowErrors?: ProblemDetails['workflowErrors'];
  } = {},
): ProblemDetails => ({
  type: 'about:blank',
  title: STATUS_CODES[status] ?? 'Error',
  status,
  code: extra.code ?? codeOf(status),
  ...(extra.detail ? { detail: extra.detail } : {}),
  ...(extra.errors ? { errors: extra.errors } : {}),
  ...(extra.workflowErrors ? { workflowErrors: extra.workflowErrors } : {}),
});

/** A Fastify error before the handler runs: malformed JSON, body too large, bad content type. */
function isFastifyClientError(e: unknown): e is Error & { statusCode: number } {
  if (!(e instanceof Error)) return false;
  const { statusCode, code } = e as Error & { statusCode?: unknown; code?: unknown };
  return (
    typeof statusCode === 'number' &&
    statusCode >= 400 &&
    statusCode < 500 &&
    typeof code === 'string' &&
    code.startsWith('FST_')
  );
}

/**
 * Maps anything thrown while handling a request to the API's one error shape (#117).
 * - `ZodValidationException` (the global pipe): 400 `validation_failed`, one `errors[]` entry per
 *   Zod issue.
 * - `HttpException`: its status; `code` and `message` from its body when it has them
 *   (`new UnauthorizedException({ code: 'invalid_credentials', message: '...' })`), else derived
 *   from the status. A 500 never shows its message: it may come from a library.
 * - Anything else: a bare 500. The error goes to the log, never to the client.
 */
export function toProblem(exception: unknown): ProblemDetails {
  if (exception instanceof ZodValidationException) {
    const { issues } = exception.getZodError() as ZodError;
    return problem(400, {
      code: 'validation_failed',
      detail: 'The request does not match the documented schema',
      errors: issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status === 500) return problem(status);
    const body = exception.getResponse();
    if (typeof body === 'string') return problem(status, { detail: body });
    const { code, message, workflowErrors } = body as {
      code?: unknown;
      message?: unknown;
      workflowErrors?: unknown;
    };
    return problem(status, {
      ...(typeof code === 'string' && /^[a-z][a-z0-9_]*$/.test(code) ? { code } : {}),
      ...(typeof message === 'string' ? { detail: message } : {}),
      ...(Array.isArray(workflowErrors)
        ? { workflowErrors: workflowErrors as ProblemDetails['workflowErrors'] }
        : {}),
    });
  }
  if (isFastifyClientError(exception)) {
    return problem(exception.statusCode, { detail: exception.message });
  }
  return problem(500);
}

/**
 * Global filter: every HTTP error of every module leaves core as `application/problem+json`,
 * including Fastify's own (malformed JSON), which Nest's adapter routes here too.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    // Only HTTP exists today; message handlers get their own error policy (#117 scope).
    if (host.getType() !== 'http') throw exception;
    const body = toProblem(exception);
    if (body.status >= 500) logger.error(exception);
    const payload = JSON.stringify(body);
    const response = host.switchToHttp().getResponse<FastifyReply | ServerResponse>();
    if ('raw' in response) {
      void response.status(body.status).header('content-type', PROBLEM_JSON).send(payload);
      return;
    }
    // Middleware (e.g. the Origin check) runs before Fastify builds a reply: Node's response.
    response.statusCode = body.status;
    response.setHeader('content-type', PROBLEM_JSON);
    response.end(payload);
  }
}
