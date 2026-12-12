import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: '../catalog.schema.ts',
  out: './migrations',
});
