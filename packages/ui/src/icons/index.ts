// Material Symbols (Apache-2.0), imported one by one so only used icons ship (ADR-0015).
// The SVG source is inlined at build time; only its path data is kept.
import accountTreeFill from '@material-symbols/svg-400/outlined/account_tree-fill.svg?raw';
import accountTree from '@material-symbols/svg-400/outlined/account_tree.svg?raw';
import add from '@material-symbols/svg-400/outlined/add.svg?raw';
import apps from '@material-symbols/svg-400/outlined/apps.svg?raw';
import arrowBack from '@material-symbols/svg-400/outlined/arrow_back.svg?raw';
import arrowDropDown from '@material-symbols/svg-400/outlined/arrow_drop_down.svg?raw';
import callSplit from '@material-symbols/svg-400/outlined/call_split.svg?raw';
import check from '@material-symbols/svg-400/outlined/check.svg?raw';
import close from '@material-symbols/svg-400/outlined/close.svg?raw';
import deleteIcon from '@material-symbols/svg-400/outlined/delete.svg?raw';
import edit from '@material-symbols/svg-400/outlined/edit.svg?raw';
import error from '@material-symbols/svg-400/outlined/error.svg?raw';
import history from '@material-symbols/svg-400/outlined/history.svg?raw';
import keyboard from '@material-symbols/svg-400/outlined/keyboard.svg?raw';
import keyboardArrowDown from '@material-symbols/svg-400/outlined/keyboard_arrow_down.svg?raw';
import logout from '@material-symbols/svg-400/outlined/logout.svg?raw';
import redo from '@material-symbols/svg-400/outlined/redo.svg?raw';
import remove from '@material-symbols/svg-400/outlined/remove.svg?raw';
import search from '@material-symbols/svg-400/outlined/search.svg?raw';
import settingsFill from '@material-symbols/svg-400/outlined/settings-fill.svg?raw';
import settings from '@material-symbols/svg-400/outlined/settings.svg?raw';
import undo from '@material-symbols/svg-400/outlined/undo.svg?raw';

const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

export const icons = {
  accountTree: pathOf(accountTree),
  accountTreeFill: pathOf(accountTreeFill),
  add: pathOf(add),
  apps: pathOf(apps),
  arrowBack: pathOf(arrowBack),
  arrowDropDown: pathOf(arrowDropDown),
  callSplit: pathOf(callSplit),
  check: pathOf(check),
  close: pathOf(close),
  delete: pathOf(deleteIcon),
  edit: pathOf(edit),
  error: pathOf(error),
  history: pathOf(history),
  keyboard: pathOf(keyboard),
  keyboardArrowDown: pathOf(keyboardArrowDown),
  logout: pathOf(logout),
  redo: pathOf(redo),
  remove: pathOf(remove),
  search: pathOf(search),
  settings: pathOf(settings),
  settingsFill: pathOf(settingsFill),
  undo: pathOf(undo),
} as const;

export type IconName = keyof typeof icons;
