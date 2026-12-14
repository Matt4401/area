// pnpm new-connector <name>: creates apps/connector-<name> from apps/connector-template (#57).
// Atomic: on any failure, the workspace is left as it was.
import { cpSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  appDir,
  composeFile,
  envExampleFile,
  envFile,
  exists,
  fail,
  includePath,
  includes,
  invalidName,
  lockFile,
  pnpm,
  read,
  root,
  templateDir,
  withEnvBlock,
  withIncludes,
  write,
} from './lib/connectors.mjs';

const USAGE = 'pnpm new-connector <name>   (kebab-case, e.g. github)';
const name = process.argv[2];
const problem = invalidName(name);
if (problem) fail(problem, USAGE);
const target = appDir(name);
if (exists(target)) fail(`apps/connector-${name} already exists`);

const snake = name.replaceAll('-', '_');
const title = name
  .split('-')
  .map((word) => word[0].toUpperCase() + word.slice(1))
  .join(' ');
const replacements = [
  ['connector-template', `connector-${name}`],
  ['connector_template', `connector_${snake}`],
  ['CONNECTOR_TEMPLATE', `CONNECTOR_${snake.toUpperCase()}`],
  ['connector.template', `connector.${name}`], // its broker queue
  ["name: 'template'", `name: '${name}'`],
  ["displayName: { en: 'Template' }", `displayName: { en: '${title}' }`], // its manifest
];
const SKIP = new Set(['node_modules', 'dist', 'coverage', '.turbo']);

function rewrite(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      rewrite(path);
      continue;
    }
    const before = read(path);
    const after = replacements.reduce((text, [from, to]) => text.replaceAll(from, to), before);
    if (after !== before) write(path, after);
  }
}

// Shared files this script edits, restored as they were if anything fails.
const saved = new Map(
  [composeFile, envExampleFile, envFile, lockFile].filter(exists).map((f) => [f, read(f)]),
);
const compose = saved.get(composeFile);
const staging = mkdtempSync(join(root, 'apps', `.connector-${name}-`));
let moved = false;
try {
  cpSync(templateDir, staging, {
    recursive: true,
    filter: (src) => !SKIP.has(src.split('/').at(-1)),
  });
  rewrite(staging);
  renameSync(staging, target);
  moved = true;
  write(composeFile, withIncludes(compose, [...includes(compose), includePath(name)]));
  for (const file of [envExampleFile, envFile].filter((f) => saved.has(f))) {
    write(file, withEnvBlock(saved.get(file), name, true));
  }
  if (!pnpm('install')) throw new Error('pnpm install failed');
} catch (error) {
  rmSync(moved ? target : staging, { recursive: true, force: true });
  for (const [file, text] of saved) write(file, text);
  fail(`${error.message}; nothing was created`);
}

console.log(`
Created apps/connector-${name} (@area/connector-${name}), included in compose.base.yaml.
Its database and broker passwords were added to .env.example${saved.has(envFile) ? ' and .env' : ''}.
Next: fill src/manifest.ts, src/env.ts and src/db/schema.ts, then
  pnpm --filter @area/connector-${name} test`);
