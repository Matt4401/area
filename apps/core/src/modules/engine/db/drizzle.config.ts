import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: '../engine.schema.ts',
  out: './migrations',
});
