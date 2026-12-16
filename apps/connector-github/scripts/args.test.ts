import { expect, test } from 'vitest';
import { parseArgs, valueOf } from './args.ts';

test('flags and repeated --param become a record each', () => {
  expect(
    parseArgs(['--user', 'u1', '--param', 'repository=acme/app', '--param', 'issueNumber=12']),
  ).toEqual({
    flags: { user: 'u1' },
    params: { repository: 'acme/app', issueNumber: 12 },
  });
});

test('pnpm passes a leading -- through', () => {
  expect(parseArgs(['--', '--user', 'u1']).flags).toEqual({ user: 'u1' });
});

test('numbers and booleans are typed, everything else stays text', () => {
  expect(['7', 'true', 'bug', '1.5', '12/labels'].map(valueOf)).toEqual([
    7,
    true,
    'bug',
    1.5,
    '12/labels',
  ]);
});

test('a value may contain =', () => {
  expect(parseArgs(['--param', 'body=a=b']).params).toEqual({ body: 'a=b' });
});

test.each([[['--user']], [['--param', 'nokey']], [['user']]])('%j is refused', (argv) => {
  expect(() => parseArgs(argv)).toThrow();
});
