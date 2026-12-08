import { defineConfig } from 'drizzle-kit';

// Paths are relative to this folder: `pnpm db:generate` runs drizzle-kit from here.
export default defineConfig({
  dialect: 'postgresql',
  schema: './schema.ts',
  out: './migrations',
});
