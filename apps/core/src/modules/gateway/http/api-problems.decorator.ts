import { applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { problemDetails } from '@area/contracts';
import { createZodDto } from 'nestjs-zod';
import { PROBLEM_JSON } from './problem-details.filter.ts';

export class ProblemDetailsDto extends createZodDto(problemDetails) {}

/**
 * Documents the errors an endpoint raises itself with the shared Problem Details schema (#117).
 * Put the `code` values a client can act on in the description. `validation_failed` and
 * `foreign_origin` come from global machinery and are added by `documentGlobalProblems`: do not
 * list them here.
 *
 * @example
 * @ApiProblems({ 401: '`invalid_credentials`', 429: '`too_many_requests`' })
 */
export function ApiProblems(responses: Readonly<Partial<Record<number, string>>>) {
  return applyDecorators(
    ApiExtraModels(ProblemDetailsDto),
    ...Object.entries(responses).map(([status, description]) =>
      ApiResponse({
        status: Number(status),
        description: description ?? '',
        content: { [PROBLEM_JSON]: { schema: { $ref: getSchemaPath(ProblemDetailsDto) } } },
      }),
    ),
  );
}
