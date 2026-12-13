import { getSchemaPath, type OpenAPIObject } from '@nestjs/swagger';
import { UNSAFE_METHODS } from '#modules/gateway/origin-check.middleware.ts';
import { ProblemDetailsDto } from './api-problems.decorator.ts';
import { PROBLEM_JSON } from './problem-details.filter.ts';

type Operation = OpenAPIObject['paths'][string]['get'] & object;

interface GlobalProblem {
  readonly status: string;
  readonly description: string;
  readonly reaches: (method: string, operation: Operation) => boolean;
}

/**
 * Problems raised by global machinery, not by a route. They are documented here once, on every
 * operation they can reach, so no route repeats them and no new route forgets them.
 * `@ApiProblems` on a route only lists what that route raises itself.
 */
const GLOBAL_PROBLEMS: readonly GlobalProblem[] = [
  {
    // The global ZodValidationPipe, on any operation that takes a body.
    status: '400',
    description: '`validation_failed`: one `errors[]` entry per invalid field',
    reaches: (_method, operation) => operation.requestBody !== undefined,
  },
  {
    // OriginCheckMiddleware, mounted on every route.
    status: '403',
    description: '`foreign_origin`: cross-site request',
    reaches: (method) => UNSAFE_METHODS.has(method.toUpperCase()),
  },
];

const METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

/**
 * Adds the global problems to every operation they reach. A route that documents its own
 * response for the same status keeps it, with the global description appended.
 */
export function documentGlobalProblems(document: OpenAPIObject): OpenAPIObject {
  const content = { [PROBLEM_JSON]: { schema: { $ref: getSchemaPath(ProblemDetailsDto) } } };
  for (const item of Object.values(document.paths)) {
    for (const [method, operation] of Object.entries(item) as [string, Operation][]) {
      if (!METHODS.has(method)) continue;
      for (const { status, description, reaches } of GLOBAL_PROBLEMS) {
        if (!reaches(method, operation)) continue;
        const own = operation.responses[status] as { description?: string } | undefined;
        operation.responses[status] = own?.description
          ? { ...own, description: `${own.description}. ${description}` }
          : { description, content };
      }
    }
  }
  return document;
}
