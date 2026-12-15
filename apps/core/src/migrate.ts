import { runMigrations } from '@area/db';

// Run by the `core-migrate` Compose service before core starts. Paths are relative to the
// working directory (the package root), where the Dockerfile keeps the migrations.
const databases = ['identity', 'credentials', 'workflow', 'catalog', 'scheduler', 'engine'];
await runMigrations(
  databases.map((name) => ({
    name,
    envPrefix: name.toUpperCase() as Uppercase<string>,
    migrationsFolder: `src/modules/${name}/db/migrations`,
  })),
);
