import type { Palette, Role } from './color.ts';

/** WCAG 2.x relative luminance of a `#rrggbb` colour. */
export function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export type PairKind = 'text' | 'ui';
export const minimumRatio: Record<PairKind, number> = { text: 4.5, ui: 3 };

export interface ContrastFailure {
  foreground: Role;
  background: Role;
  kind: PairKind;
  ratio: number;
}

/** Every listed pair below its WCAG AA minimum. Empty when the palette passes. */
export function contrastFailures(
  palette: Palette,
  pairs: readonly (readonly [Role, Role, PairKind])[],
): ContrastFailure[] {
  return pairs.flatMap(([foreground, background, kind]) => {
    const ratio = contrastRatio(palette[foreground], palette[background]);
    return ratio < minimumRatio[kind] ? [{ foreground, background, kind, ratio }] : [];
  });
}
