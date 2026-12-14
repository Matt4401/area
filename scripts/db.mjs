#!/usr/bin/env node
// Runs drizzle-kit on every database of the repo (ADR-0005).
// A database is a folder holding a drizzle.config.ts, inside the module that owns
// it, e.g. apps/core/src/modules/identity/db/.
//
//   pnpm db:generate [-- --name add_users]   write a migration for each changed schema
//   pnpm db:check                            fail if a schema changed without a committed migration
//
// db:check runs `drizzle-kit check` (migration folder consistency), then
// `drizzle-kit generate`, and fails if that created or changed any file under
// a migrations folder, naming the owner of each database that drifted. It
// needs no database. CI runs it in the `migrations` job (#92); a new database
// is picked up as soon as its drizzle.config.ts exists.
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';

const [command, ...rest] = process.argv.slice(2);
// `pnpm db:generate -- --name x` forwards the `--` itself.
const extra = rest[0] === '--' ? rest.slice(1) : rest;
if (command !== 'generate' && command !== 'check') {
  console.error('usage: node scripts/db.mjs <generate|check> [drizzle-kit args]');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const configs = git(
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  '**/drizzle.config.ts',
)
  .split('\n')
  .filter((file) => file && !file.includes('node_modules/'));

if (configs.length === 0) {
  console.log('db: no drizzle.config.ts found');
  process.exit(0);
}

/** Who owns a database folder: `apps/core, module identity`, `apps/connector-x`, ... */
const ownerOf = (dir) => {
  const module = /^(apps\/[^/]+)\/src\/modules\/([^/]+)\//.exec(`${dir}/`);
  if (module) return `${module[1]}, module ${module[2]}`;
  return /^(?:apps|packages)\/[^/]+/.exec(dir)?.[0] ?? dir;
};

const kit = (dir, args) => {
  const run = spawnSync('pnpm', ['exec', 'drizzle-kit', ...args], { cwd: dir, stdio: 'inherit' });
  if (run.status !== 0) {
    console.error(`db: drizzle-kit ${args[0]} failed in ${dir}`);
    process.exit(run.status ?? 1);
  }
};

// Schemas re-export the outbox tables from @area/messaging (ADR-0008), which
// drizzle-kit loads from its dist like any runtime import: build it first.
const build = spawnSync('pnpm', ['--filter', '@area/messaging', 'build'], { stdio: 'inherit' });
if (build.status !== 0) {
  console.error('db: building @area/messaging failed');
  process.exit(build.status ?? 1);
}

for (const config of configs) {
  const dir = dirname(config);
  console.log(`\ndb: ${dir}`);
  if (command === 'check') kit(dir, ['check']);
  kit(dir, ['generate', ...(command === 'generate' ? extra : [])]);
}

if (command === 'check') {
  const drifted = configs
    .map((config) => dirname(config))
    .map((dir) => ({
      dir,
      files: git('status', '--porcelain', '--untracked-files=all', '--', `${dir}/migrations`)
        .split('\n')
        // .gitkeep only keeps an empty migrations folder in git: not a migration.
        .filter((line) => line && !line.endsWith('/.gitkeep'))
        .join('\n'),
    }))
    .filter(({ files }) => files);
  if (drifted.length > 0) {
    console.error('\ndb: schema and migrations disagree.');
    for (const { dir, files } of drifted) {
      console.error(`\n  owner: ${ownerOf(dir)} (${dir})\n${files.replace(/^/gm, '    ')}`);
    }
    console.error('\nRun `pnpm db:generate`, review the SQL and commit it with the schema change.');
    process.exit(1);
  }
  console.log('\ndb: every schema matches its committed migrations');
}
