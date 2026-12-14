import { describe, expect, it } from 'vitest';
import { roles, type Palette } from './color.ts';
import { contrastPairs } from './config.ts';
import { contrastFailures, contrastRatio } from './contrast.ts';
import { buildTokens } from './generate.ts';

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
  });
});

describe('brand palette', () => {
  const tokens = buildTokens();

  it.each(['light', 'dark'] as const)('meets WCAG AA on every listed pair in %s', (theme) => {
    expect(contrastFailures(tokens[theme], contrastPairs)).toEqual([]);
  });

  it('reports a pair below AA', () => {
    const grey = Object.fromEntries(roles.map((r) => [r, '#808080'])) as Palette;
    const bad: Palette = { ...grey, primary: '#ff8a50', onPrimary: '#ffffff' };
    expect(contrastFailures(bad, [['onPrimary', 'primary', 'text']])).toEqual([
      expect.objectContaining({ foreground: 'onPrimary', background: 'primary', kind: 'text' }),
    ]);
  });
});
