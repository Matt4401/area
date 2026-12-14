import type { OpenAPIObject } from '@nestjs/swagger';

/**
 * `nullable` without `type` is ignored by OpenAPI 3.0 and rejected by strict validators. zod's
 * `z.json()` comes out that way (a union with `nullable: true`), so a `null` value looks invalid
 * to generated clients. Moves the null into the union itself: `{ type: 'null' }`.
 */
export function fixNullableUnions(document: OpenAPIObject): OpenAPIObject {
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== 'object' || node === null) return;
    const schema = node as Record<string, unknown>;
    const union = schema.anyOf ?? schema.oneOf;
    if (schema.nullable === true && schema.type === undefined && Array.isArray(union)) {
      delete schema.nullable;
      union.push({ type: 'null' });
    }
    Object.values(schema).forEach(walk);
  };
  walk(document);
  return document;
}
