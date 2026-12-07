import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: '../workflow.schema.ts',
  out: './migrations',
});
