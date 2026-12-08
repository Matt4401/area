import { fileURLToPath } from 'node:url';
import { migrateConnector } from '@area/connector-kit';
import { db } from './db/db.ts';

// Run by the `connector-template-migrate` Compose service before the app starts.
// The same path works from src/ and dist/: migrations are not compiled.
await migrateConnector({
  db,
  migrationsFolder: fileURLToPath(new URL('../src/db/migrations', import.meta.url)),
});
