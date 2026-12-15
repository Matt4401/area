import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: '../scheduler.schema.ts',
  out: './migrations',
});
