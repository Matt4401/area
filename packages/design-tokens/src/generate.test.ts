import { describe, expect, it } from 'vitest';
import { staleOutputs } from './generate.ts';

describe('generated files', () => {
  // CI gate: a token change without `pnpm --filter @area/design-tokens generate` fails here.
  it('are up to date with src/config.ts', () => {
    expect(staleOutputs()).toEqual([]);
  });
});
