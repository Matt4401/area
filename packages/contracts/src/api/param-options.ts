import { z } from 'zod';
import { paramOption } from '../messages/flows.js';

/**
 * `POST /api/catalog/nodes/{ref}/params/{key}/options`: the values the user already chose for
 * the parameters the dynamic one `dependsOn` (#170). Other keys are ignored.
 */
export const paramOptionsRequest = z.strictObject({
  values: z.record(z.string(), z.string().max(500)).default({}),
});
export type ParamOptionsRequest = z.infer<typeof paramOptionsRequest>;

/** The choices, fetched from the user's own account. Never cached. */
export const paramOptionsResponse = z.strictObject({
  options: z.array(paramOption),
});
export type ParamOptionsResponse = z.infer<typeof paramOptionsResponse>;
