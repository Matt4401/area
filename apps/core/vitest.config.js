import { fileURLToPath } from 'node:url';
import { nodePreset } from '@area/vitest-config/node';
import { mergeConfig } from 'vitest/config';

// Workspace packages run from dist at runtime; tests read their src, so `pnpm test`
// works on a clean checkout without building them first.
const src = (pkg) => fileURLToPath(new URL(`../../packages/${pkg}/src/index.ts`, import.meta.url));

export default mergeConfig(nodePreset, {
  resolve: { alias: { '@area/config': src('config'), '@area/contracts': src('contracts') } },
});
