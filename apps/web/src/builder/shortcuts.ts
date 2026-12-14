/**
 * The canvas shortcuts (#251, #252, #253): one table for what the keys do (BuilderPage)
 * and what the help lists (ShortcutsDialog), so the two cannot drift apart.
 * Each action's help text is `builder.keys.<action>`.
 */

export type ShortcutAction =
  | 'tab'
  | 'arrows'
  | 'enter'
  | 'add'
  | 'link'
  | 'delete'
  | 'escape'
  | 'select'
  | 'move'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'paste'
  | 'help';

/**
 * A key press. `key` is `KeyboardEvent.key`, compared without case. `mod` is
 * Ctrl or Cmd; `mod` and `alt` must match, `shift` only when it is set.
 */
export interface Combo {
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface Shortcut {
  action: ShortcutAction;
  /** The keys as the help shows them. */
  keys: string;
  /** The presses the canvas handles; none when xyflow or the browser does (Tab, Enter, Escape, Shift + Enter, Alt + arrows). */
  combos: Combo[];
  /** Acts on the focused step, so only fires when a step has focus. */
  onStep?: boolean;
}

const press = (...keys: string[]): Combo[] => keys.map((key) => ({ key }));

export const SHORTCUTS: readonly Shortcut[] = [
  { action: 'tab', keys: 'Tab', combos: [] },
  {
    action: 'arrows',
    keys: '← ↑ → ↓',
    combos: press('ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'),
    onStep: true,
  },
  { action: 'enter', keys: 'Enter', combos: [] },
  { action: 'add', keys: 'A', combos: press('a', '+'), onStep: true },
  { action: 'link', keys: 'L', combos: press('l'), onStep: true },
  { action: 'delete', keys: 'Delete', combos: press('Delete', 'Backspace'), onStep: true },
  { action: 'escape', keys: 'Escape', combos: [] },
  { action: 'select', keys: 'Shift + Enter', combos: [] },
  { action: 'move', keys: 'Alt + ← ↑ → ↓', combos: [] },
  { action: 'undo', keys: 'Ctrl + Z', combos: [{ key: 'z', mod: true, shift: false }] },
  {
    action: 'redo',
    keys: 'Ctrl + Shift + Z',
    combos: [
      { key: 'z', mod: true, shift: true },
      { key: 'y', mod: true },
    ],
  },
  { action: 'copy', keys: 'Ctrl + C', combos: [{ key: 'c', mod: true }] },
  { action: 'paste', keys: 'Ctrl + V', combos: [{ key: 'v', mod: true }] },
  { action: 'help', keys: '?', combos: press('?') },
];

const matches = (combo: Combo, event: KeyboardEvent) =>
  combo.key.toLowerCase() === event.key.toLowerCase() &&
  !!combo.mod === (event.ctrlKey || event.metaKey) &&
  !!combo.alt === event.altKey &&
  (combo.shift === undefined || combo.shift === event.shiftKey);

/** The action a key press asks for; step actions only when `onStep`. */
export function shortcutFor(event: KeyboardEvent, onStep: boolean): ShortcutAction | undefined {
  return SHORTCUTS.find(
    (shortcut) =>
      (onStep || !shortcut.onStep) && shortcut.combos.some((combo) => matches(combo, event)),
  )?.action;
}
