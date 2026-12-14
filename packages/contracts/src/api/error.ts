import { z } from 'zod';
import { workflowError } from './workflow.js';

/**
 * Body of every error response of the API, served as `application/problem+json` (RFC 9457
 * Problem Details, plus our `code` and `errors`). Clients branch on `code`, never on `detail`.
 */
export const problemDetails = z.object({
  type: z
    .literal('about:blank')
    .describe('Always `about:blank`: the meaning is in `status` and `code`'),
  title: z.string().describe('HTTP status phrase, e.g. `Unauthorized`'),
  status: z.int().min(400).max(599).describe('Same as the HTTP status code'),
  code: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .describe('Stable machine-readable reason, e.g. `validation_failed`, `invalid_credentials`'),
  detail: z
    .string()
    .optional()
    .describe('Human-readable explanation, in English; may change, do not parse it'),
  errors: z
    .array(
      z.object({
        path: z.string().describe('Dotted path of the invalid field; empty for the whole body'),
        message: z.string(),
      }),
    )
    .optional()
    .describe('Only with `code: "validation_failed"`: one entry per problem in the request'),
  workflowErrors: z
    .array(workflowError)
    .optional()
    .describe('Only with `code: "workflow_invalid"`: why the workflow cannot be saved or enabled'),
});
export type ProblemDetails = z.infer<typeof problemDetails>;
