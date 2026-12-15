import { describe, expect, it } from 'vitest';
import { springs } from './config.ts';
import { springToEasing } from './motion.ts';

const points = (easing: string): number[] =>
  easing
    .replace(/^linear\(|\)$/g, '')
    .split(', ')
    .map(Number);

describe('springToEasing', () => {
  it('starts at 0 and ends at 1', () => {
    const p = points(springToEasing(springs['spatial-default']).easing);
    expect(p[0]).toBe(0);
    expect(p.at(-1)).toBe(1);
  });

  it('overshoots for an underdamped spatial spring', () => {
    expect(Math.max(...points(springToEasing(springs['spatial-fast']).easing))).toBeGreaterThan(1);
  });

  it('never overshoots for a critically damped effects spring', () => {
    expect(Math.max(...points(springToEasing(springs['effects-default']).easing))).toBe(1);
  });

  it('settles faster when stiffer', () => {
    const fast = springToEasing(springs['effects-fast']).durationMs;
    const slow = springToEasing(springs['effects-slow']).durationMs;
    expect(fast).toBeLessThan(slow);
  });
});
