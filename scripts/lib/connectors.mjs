// Shared helpers of `pnpm new-connector` and `pnpm remove-connector` (#57).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const templateDir = `${root}apps/connector-template`;
export const composeFile = `${root}compose.base.yaml`;
export const lockFile = `${root}pnpm-lock.yaml`;
export const envExampleFile = `${root}.env.example`;
export const envFile = `${root}.env`;

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const RESERVED = new Set(['template', 'kit', 'core']);

export const appDir = (name) => `${root}apps/connector-${name}`;
export const includePath = (name) => `apps/connector-${name}/compose.yaml`;

/** Returns why `name` cannot be a connector name, or null if it can. */
export function invalidName(name) {
  if (!name) return 'a name is required';
  if (!NAME.test(name)) return `"${name}" is not kebab-case (a-z, 0-9, single dashes)`;
  if (RESERVED.has(name)) return `"${name}" is reserved`;
  return null;
}

export function fail(message, usage) {
  console.error(`error: ${message}`);
  if (usage) console.error(`usage: ${usage}`);
  process.exit(1);
}

// The compose.base.yaml `include:` block, delimited by this marker comment.
const MARKER = '# Connector services, one compose.yaml each (#57).';
const BLOCK_HEADER = [
  MARKER,
  '# Managed by `pnpm new-connector` and `pnpm remove-connector`: do not edit by hand.',
  'include:',
];

/** Returns compose.base.yaml text with its connector `include:` list replaced by `paths`. */
export function withIncludes(text, paths) {
  const lines = text.split('\n');
  const start = lines.indexOf(MARKER);
  let end = start;
  if (start !== -1) {
    end = start + BLOCK_HEADER.length;
    while (end < lines.length && lines[end].startsWith('  - ')) end += 1;
    if (lines[end] === '') end += 1;
  }
  const block = paths.length
    ? [...BLOCK_HEADER, ...[...paths].sort().map((p) => `  - ${p}`), '']
    : [];
  const at = start === -1 ? lines.indexOf('services:') : start;
  if (at === -1) throw new Error('compose.base.yaml has no top-level `services:` key');
  lines.splice(at, start === -1 ? 0 : end - start, ...block);
  return lines.join('\n');
}

/** The connector compose files currently included by compose.base.yaml. */
export function includes(text) {
  const lines = text.split('\n');
  const start = lines.indexOf(MARKER);
  if (start === -1) return [];
  const out = [];
  for (let i = start + BLOCK_HEADER.length; lines[i]?.startsWith('  - '); i += 1) {
    out.push(lines[i].slice(4));
  }
  return out;
}

// Each connector's database and broker passwords in .env.example (and the local .env):
// one delimited block per connector, after this marker line.
const ENV_MARKER = '# by `pnpm new-connector` and `pnpm remove-connector`.';
const envBlockStart = (name) => `# >>> connector-${name}`;
const envBlockEnd = (name) => `# <<< connector-${name}`;

/** The lines new-connector adds to the env files for `name`. */
export function envBlock(name) {
  const prefix = `CONNECTOR_${name.replaceAll('-', '_').toUpperCase()}`;
  return [
    envBlockStart(name),
    `${prefix}_DB_OWNER_PASSWORD=dev-connector-${name}-owner`,
    `${prefix}_DB_RUNTIME_PASSWORD=dev-connector-${name}-runtime`,
    `${prefix}_BROKER_PASSWORD=dev-connector-${name}-broker`,
    envBlockEnd(name),
  ];
}

/** Returns env file text with the block of `name` added (`add`) or removed. */
export function withEnvBlock(text, name, add) {
  const lines = text.split('\n');
  const start = lines.indexOf(envBlockStart(name));
  if (start !== -1) lines.splice(start, lines.indexOf(envBlockEnd(name), start) - start + 1);
  if (!add) return lines.join('\n');
  let at = lines.indexOf(ENV_MARKER);
  if (at === -1) {
    // A local .env made before connectors existed: append at the end.
    while (lines.at(-1) === '') lines.pop();
    lines.push('', ENV_MARKER, '');
    at = lines.length - 2;
  }
  // Keep blocks sorted by name, right after the marker.
  let end = at + 1;
  while (lines[end]?.startsWith('# >>> connector-') && lines[end] < envBlockStart(name)) {
    end = lines.indexOf(lines[end].replace('>>>', '<<<'), end) + 1;
  }
  lines.splice(end, 0, ...envBlock(name));
  return lines.join('\n');
}

export const read = (file) => readFileSync(file, 'utf8');
export const write = (file, text) => writeFileSync(file, text);
export const exists = existsSync;

/** Runs pnpm in the workspace root; returns true on success. */
export function pnpm(...args) {
  const res = spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' });
  return res.status === 0;
}
