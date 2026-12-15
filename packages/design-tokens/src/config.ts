/**
 * Single source of the AREA design tokens (ADR-0015): Material 3 Expressive,
 * shared by the web client and the Android app. Edit here, then run
 * `pnpm --filter @area/design-tokens generate` and commit the outputs.
 */

/** Placeholder: the orange of the fox logo. Final colour is voted in #212. */
export const seed = '#E86925';

/**
 * Material Color Utilities scheme variant. Fidelity keeps the seed's hue and
 * chroma in the primary container, so the brand orange stays recognisable;
 * TonalSpot and Expressive drift to brown or salmon for this seed.
 */
export const variant = 'fidelity' as const;

/** Material Color Utilities colour spec. 2025 is the M3 Expressive spec. */
export const specVersion = '2025' as const;

/** M3 Expressive shape scale, corner radius in dp (web: 1dp = 1px). */
export const shape = {
  none: 0,
  'extra-small': 4,
  small: 8,
  medium: 12,
  large: 16,
  'large-increased': 20,
  'extra-large': 28,
  'extra-large-increased': 32,
  'extra-extra-large': 48,
  full: 9999,
} as const;

export interface TypeStyle {
  /** Font size in sp (web: px). */
  size: number;
  lineHeight: number;
  /** Letter spacing in sp (web: px). */
  tracking: number;
  weight: number;
}

const style = (size: number, lineHeight: number, tracking: number, weight: number): TypeStyle => ({
  size,
  lineHeight,
  tracking,
  weight,
});

/** M3 type scale (baseline values). */
export const typeScale = {
  'display-large': style(57, 64, -0.25, 400),
  'display-medium': style(45, 52, 0, 400),
  'display-small': style(36, 44, 0, 400),
  'headline-large': style(32, 40, 0, 400),
  'headline-medium': style(28, 36, 0, 400),
  'headline-small': style(24, 32, 0, 400),
  'title-large': style(22, 28, 0, 400),
  'title-medium': style(16, 24, 0.15, 500),
  'title-small': style(14, 20, 0.1, 500),
  'body-large': style(16, 24, 0.5, 400),
  'body-medium': style(14, 20, 0.25, 400),
  'body-small': style(12, 16, 0.4, 400),
  'label-large': style(14, 20, 0.1, 500),
  'label-medium': style(12, 16, 0.5, 500),
  'label-small': style(11, 16, 0.5, 500),
} as const satisfies Record<string, TypeStyle>;

/** M3 Expressive emphasized styles: same metrics, heavier weight. */
export const emphasizedWeight = (weight: number): number => (weight >= 500 ? 700 : 500);

export interface Spring {
  dampingRatio: number;
  stiffness: number;
}

/**
 * M3 Expressive motion scheme (Compose `MotionScheme.expressive()`).
 * Spatial springs move and resize things and may overshoot; effects springs
 * fade and recolour and never overshoot.
 */
export const springs = {
  'spatial-fast': { dampingRatio: 0.6, stiffness: 800 },
  'spatial-default': { dampingRatio: 0.8, stiffness: 380 },
  'spatial-slow': { dampingRatio: 0.8, stiffness: 200 },
  'effects-fast': { dampingRatio: 1, stiffness: 3800 },
  'effects-default': { dampingRatio: 1, stiffness: 1600 },
  'effects-slow': { dampingRatio: 1, stiffness: 800 },
} as const satisfies Record<string, Spring>;

/** Font stack; Roboto Flex is self-hosted by packages/ui. */
export const fontFamily = "'Roboto Flex Variable', 'Roboto Flex', Roboto, system-ui, sans-serif";

/**
 * Role pairs checked against WCAG AA in light and dark: 4.5:1 for text,
 * 3:1 for non-text UI (outlines against their surface).
 */
export const contrastPairs = [
  ['onPrimary', 'primary', 'text'],
  ['onPrimaryContainer', 'primaryContainer', 'text'],
  ['onSecondary', 'secondary', 'text'],
  ['onSecondaryContainer', 'secondaryContainer', 'text'],
  ['onTertiary', 'tertiary', 'text'],
  ['onTertiaryContainer', 'tertiaryContainer', 'text'],
  ['onError', 'error', 'text'],
  ['onErrorContainer', 'errorContainer', 'text'],
  ['onSurface', 'surface', 'text'],
  ['onSurface', 'surfaceContainerHighest', 'text'],
  ['onSurfaceVariant', 'surface', 'text'],
  ['onSurfaceVariant', 'surfaceContainerHighest', 'text'],
  ['primary', 'surface', 'text'],
  ['error', 'surface', 'text'],
  ['inverseOnSurface', 'inverseSurface', 'text'],
  ['inversePrimary', 'inverseSurface', 'text'],
  ['outline', 'surface', 'ui'],
  ['outline', 'surfaceContainerHighest', 'ui'],
] as const;
