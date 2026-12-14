// Material Symbols (Apache-2.0), imported one by one so only used icons ship (ADR-0015).
// The SVG source is inlined at build time; only its path data is kept.
import arrowDropDown from '@material-symbols/svg-400/outlined/arrow_drop_down.svg?raw';
import check from '@material-symbols/svg-400/outlined/check.svg?raw';
import close from '@material-symbols/svg-400/outlined/close.svg?raw';
import error from '@material-symbols/svg-400/outlined/error.svg?raw';
import remove from '@material-symbols/svg-400/outlined/remove.svg?raw';

const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

export const icons = {
  arrowDropDown: pathOf(arrowDropDown),
  check: pathOf(check),
  close: pathOf(close),
  error: pathOf(error),
  remove: pathOf(remove),
} as const;

export type IconName = keyof typeof icons;
