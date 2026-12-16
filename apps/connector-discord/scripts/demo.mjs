// pnpm demo:discord <up|fail|ok|status|down>: the retry demo (#284, ../README.md#retry-demo).
//   up      starts the stub (profile `demo`) and points the connector at it
//   fail    the stub answers 503 to every Discord call
//   ok      the stub forwards to the real Discord again
//   status  prints the mode and how many 503 it sent
//   down    points the connector back at discord.com and removes the stub
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const STUB_URL = 'http://discord-stub:8080/api/v10';
const command = process.argv.slice(2).find((arg) => arg !== '--');

function compose(args, env = {}) {
  const result = spawnSync('docker', ['compose', '--profile', 'demo', ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const control = (method, path) =>
  compose([
    'exec',
    '-T',
    'discord-stub',
    'wget',
    '-q',
    '-O',
    '-',
    ...(method === 'POST' ? ['--post-data='] : []),
    `http://127.0.0.1:8081${path}`,
  ]);

switch (command) {
  case 'up':
    compose(['up', '-d', '--build', '--wait', 'discord-stub', 'connector-discord'], {
      DISCORD_API_URL: STUB_URL,
    });
    console.log('connector-discord now calls Discord through discord-stub (mode ok)');
    break;
  case 'fail':
  case 'ok':
    control('POST', `/${command}`);
    console.log();
    break;
  case 'status':
    control('GET', '/');
    console.log();
    break;
  case 'down':
    // Without DISCORD_API_URL the connector is recreated with its default, discord.com.
    compose(['up', '-d', '--wait', 'connector-discord'], { DISCORD_API_URL: '' });
    compose(['rm', '-s', '-f', 'discord-stub']);
    break;
  default:
    console.error('usage: pnpm demo:discord <up|fail|ok|status|down>');
    process.exit(2);
}
