import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';
import fr from '../i18n/locales/fr.json';
import { SHORTCUTS, shortcutFor } from '../builder/shortcuts';

const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: k, ...init });

describe('builder shortcuts (#251)', () => {
  it('describes every shortcut of the table in both languages', () => {
    for (const { action } of SHORTCUTS) {
      expect(en.builder.keys).toHaveProperty(action);
      expect(fr.builder.keys).toHaveProperty(action);
    }
  });

  it('finds the action of a key press, step actions only on a step', () => {
    expect(shortcutFor(key('a'), true)).toBe('add');
    expect(shortcutFor(key('A', { shiftKey: true }), true)).toBe('add');
    expect(shortcutFor(key('+', { shiftKey: true }), true)).toBe('add');
    expect(shortcutFor(key('Backspace'), true)).toBe('delete');
    expect(shortcutFor(key('ArrowLeft'), true)).toBe('arrows');
    expect(shortcutFor(key('a'), false)).toBeUndefined();
    expect(shortcutFor(key('?', { shiftKey: true }), false)).toBe('help');
  });

  it('finds the Ctrl or Cmd commands anywhere on the canvas (#252)', () => {
    expect(shortcutFor(key('z', { ctrlKey: true }), false)).toBe('undo');
    expect(shortcutFor(key('Z', { metaKey: true, shiftKey: true }), false)).toBe('redo');
    expect(shortcutFor(key('y', { ctrlKey: true }), false)).toBe('redo');
    expect(shortcutFor(key('c', { metaKey: true }), true)).toBe('copy');
    expect(shortcutFor(key('v', { ctrlKey: true }), false)).toBe('paste');
    expect(shortcutFor(key('z', { ctrlKey: true, altKey: true }), false)).toBeUndefined();
  });

  it('leaves other presses with Ctrl, Cmd or Alt to the browser', () => {
    expect(shortcutFor(key('a', { ctrlKey: true }), true)).toBeUndefined();
    expect(shortcutFor(key('l', { metaKey: true }), true)).toBeUndefined();
    expect(shortcutFor(key('ArrowRight', { altKey: true }), true)).toBeUndefined();
  });
});
