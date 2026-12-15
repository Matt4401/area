import {
  argbFromHex,
  type DynamicScheme,
  Hct,
  hexFromArgb,
  SchemeContent,
  SchemeExpressive,
  SchemeFidelity,
  SchemeTonalSpot,
} from '@material/material-color-utilities';

/** Colour roles shared by the CSS and the Compose `ColorScheme`, in Compose order. */
export const roles = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'inversePrimary',
  'secondary',
  'onSecondary',
  'secondaryContainer',
  'onSecondaryContainer',
  'tertiary',
  'onTertiary',
  'tertiaryContainer',
  'onTertiaryContainer',
  'background',
  'onBackground',
  'surface',
  'onSurface',
  'surfaceVariant',
  'onSurfaceVariant',
  'surfaceTint',
  'inverseSurface',
  'inverseOnSurface',
  'error',
  'onError',
  'errorContainer',
  'onErrorContainer',
  'outline',
  'outlineVariant',
  'scrim',
  'surfaceBright',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'surfaceContainerLow',
  'surfaceContainerLowest',
  'surfaceDim',
] as const;

export type Role = (typeof roles)[number];
/** Role to `#rrggbb`. */
export type Palette = Record<Role, string>;

const variants = {
  fidelity: SchemeFidelity,
  content: SchemeContent,
  tonalSpot: SchemeTonalSpot,
  expressive: SchemeExpressive,
} as const;

export type Variant = keyof typeof variants;

export function buildPalette(
  seed: string,
  variant: Variant,
  specVersion: '2021' | '2025',
  dark: boolean,
): Palette {
  const Scheme = variants[variant];
  const scheme: DynamicScheme = new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0, specVersion);
  return Object.fromEntries(roles.map((role) => [role, hexFromArgb(scheme[role])])) as Palette;
}

/** `onPrimaryContainer` -> `on-primary-container`. */
export const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
