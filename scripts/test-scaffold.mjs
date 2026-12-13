// pnpm test:scaffold: proves the connector template end to end (#57).
// Scaffolds `demo`, checks it builds, lints, tests and boots without edits, then
// removes it and checks the workspace still builds. Slow: kept out of `pnpm test`.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  appDir,
  composeFile,
  envBlock,
  envExampleFile,
  envFile,
  exists,
  root,
} from './lib/connectors.mjs';

const NAME = 'demo';
const PKG = `@area/connector-${NAME}`;
let failures = 0;

const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: root, stdio: opts.quiet ? 'pipe' : 'inherit', ...opts }).status;
const step = (title) => console.log(`\n▶ ${title}`);
function check(title, ok) {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${title}`);
  if (!ok) failures += 1;
  return ok;
}
const hasDocker = run('docker', ['compose', 'version'], { quiet: true }) === 0;
const composeValid = () =>
  !hasDocker || run('docker', ['compose', 'config', '--quiet'], { quiet: true }) === 0;

function filesUnder(dir) {
  return readdirSync(dir).flatMap((entry) => {
    if (['node_modules', 'dist'].includes(entry)) return [];
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function boots(dir) {
  const port = await freePort();
  const child = spawn(process.execPath, ['dist/main.js'], {
    cwd: dir,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(port),
      // No PostgreSQL needed: the pool connects on the first query.
      CONNECTOR_DEMO_DATABASE_URL: `postgres://connector_${NAME}_runtime:pw@localhost:5432/connector_${NAME}`,
      // No RabbitMQ either: unreachable on purpose, so /health says degraded.
      CONNECTOR_DEMO_BROKER_URL: `amqp://connector-${NAME}:pw@127.0.0.1:1/area`,
    },
  });
  try {
    for (let i = 0; i < 40; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.status === 503 && (await res.json()).status === 'degraded') return true;
      } catch {
        // not listening yet
      }
      await sleep(250);
    }
    return false;
  } finally {
    child.kill('SIGTERM');
  }
}

if (exists(appDir(NAME))) {
  console.error(`apps/connector-${NAME} already exists: remove it before running this test.`);
  process.exit(1);
}
if (!hasDocker) console.log('docker compose not found: compose checks are skipped.');

// compose.base.yaml reads .env (db-bootstrap's env_file). CI has none: use a copy of
// .env.example for the run, which also proves every required key is listed there.
// An existing .env is never overwritten.
const tempEnv = !exists(envFile);
if (tempEnv) copyFileSync(envExampleFile, envFile);
process.on('exit', () => {
  if (tempEnv) rmSync(envFile, { force: true });
});

const composeBefore = readFileSync(composeFile, 'utf8');
const envExampleBefore = readFileSync(envExampleFile, 'utf8');
const appsBefore = readdirSync(join(root, 'apps')).join();

step('Invalid names are refused without writing anything');
for (const bad of ['Bad_Name', 'template', '-demo', '']) {
  const status = run('node', ['scripts/new-connector.mjs', bad], { quiet: true });
  check(`"${bad}" refused`, status !== 0);
}
check(
  'workspace untouched',
  readFileSync(composeFile, 'utf8') === composeBefore &&
    readFileSync(envExampleFile, 'utf8') === envExampleBefore &&
    readdirSync(join(root, 'apps')).join() === appsBefore,
);

try {
  step(`pnpm new-connector ${NAME}`);
  if (!check('scaffold succeeds', run('pnpm', ['new-connector', NAME]) === 0)) {
    throw new Error('scaffold failed');
  }
  const leftovers = filesUnder(appDir(NAME)).filter((file) =>
    /connector[-_.]template|CONNECTOR_TEMPLATE|name: 'template'|en: 'Template'/.test(
      readFileSync(file, 'utf8'),
    ),
  );
  check(`no template name left (${leftovers.join(', ') || 'none'})`, leftovers.length === 0);
  check(
    '.env.example lists its database and broker passwords',
    readFileSync(envExampleFile, 'utf8').includes(envBlock(NAME).join('\n')),
  );
  check('compose.base.yaml includes it and is valid', composeValid());

  step('Generated app builds, lints, typechecks and tests without edits');
  check('build', run('pnpm', ['--filter', `${PKG}...`, 'build']) === 0);
  for (const script of ['lint', 'typecheck', 'test']) {
    check(script, run('pnpm', ['--filter', PKG, script]) === 0);
  }

  // #92: CI picks up a new database without editing ci.yml.
  step('Database checks pick up the generated app');
  const dbCheck = spawnSync('pnpm', ['db:check'], { cwd: root, encoding: 'utf8' });
  check(
    'pnpm db:check covers apps/connector-demo and passes',
    dbCheck.status === 0 && dbCheck.stdout.includes(`apps/connector-${NAME}/src/db`),
  );
  // Same command as the root `test:db`, limited to this package.
  const testDb = spawnSync('pnpm', ['-r', '--if-present', '--filter', PKG, 'test:db'], {
    cwd: root,
    encoding: 'utf8',
  });
  check(
    'pnpm test:db runs its *.db.test.ts',
    (testDb.stdout + testDb.stderr).includes('vitest run .db.test.ts'),
  );
  if (hasDocker) check('its test:db passes (Docker)', testDb.status === 0);

  step('Generated app boots and answers GET /health');
  check('GET /health returns 503 degraded without a broker', await boots(appDir(NAME)));
  const migrate = spawnSync(process.execPath, ['dist/migrate.js'], {
    cwd: appDir(NAME),
    encoding: 'utf8',
    env: { ...process.env, CONNECTOR_DEMO_MIGRATION_DATABASE_URL: '' },
  });
  check(
    'migrate refuses to run without its owner URL',
    migrate.status !== 0 &&
      migrate.stderr.includes('CONNECTOR_DEMO_MIGRATION_DATABASE_URL: missing'),
  );
} finally {
  step(`pnpm remove-connector ${NAME}`);
  check('removal succeeds', run('pnpm', ['remove-connector', NAME]) === 0);
}

step('Workspace still builds without it');
check(
  'compose.base.yaml and .env.example are back to their original content',
  readFileSync(composeFile, 'utf8') === composeBefore &&
    readFileSync(envExampleFile, 'utf8') === envExampleBefore,
);
check('compose.base.yaml is valid', composeValid());
check('pnpm build', run('pnpm', ['build']) === 0);
check('pnpm typecheck', run('pnpm', ['typecheck']) === 0);

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll scaffold checks passed.');
process.exit(failures ? 1 : 0);
