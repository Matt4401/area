import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

/**
 * Types for the API client (#120, ADR-0003), from core's committed OpenAPI
 * description. Run `pnpm --filter @area/web api:generate` after an API change;
 * a test fails while the committed file is stale.
 */
const webDir = join(dirname(fileURLToPath(import.meta.url)), '..');
export const specPath = join(webDir, '../core/openapi.json');
export const schemaPath = join(webDir, 'src/api/schema.d.ts');

const HEADER = `// Generated from apps/core/openapi.json by \`pnpm --filter @area/web api:generate\`. Do not edit.\n\n`;

export async function renderSchema(): Promise<string> {
  const spec = JSON.parse(readFileSync(specPath, 'utf8')) as Parameters<typeof openapiTS>[0];
  return HEADER + astToString(await openapiTS(spec, { alphabetize: true }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(schemaPath, await renderSchema());
  console.log('wrote apps/web/src/api/schema.d.ts');
}
