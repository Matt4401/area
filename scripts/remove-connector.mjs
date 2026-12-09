// pnpm remove-connector <name>: deletes apps/connector-<name> and its compose include (#57).
import { rmSync } from 'node:fs';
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
  pnpm,
  read,
  withEnvBlock,
  withIncludes,
  write,
} from './lib/connectors.mjs';

const USAGE = 'pnpm remove-connector <name>';
const name = process.argv[2];
const problem = invalidName(name);
if (problem) fail(problem, USAGE);
const target = appDir(name);
const compose = read(composeFile);
const listed = includes(compose);
if (!exists(target) && !listed.includes(includePath(name))) {
  fail(`apps/connector-${name} does not exist`);
}

rmSync(target, { recursive: true, force: true });
write(
  composeFile,
  withIncludes(
    compose,
    listed.filter((p) => p !== includePath(name)),
  ),
);
for (const file of [envExampleFile, envFile].filter(exists)) {
  write(file, withEnvBlock(read(file), name, false));
}
if (!pnpm('install')) fail('pnpm install failed after removing the connector');
console.log(`Removed apps/connector-${name}, its compose include and its env block.`);
