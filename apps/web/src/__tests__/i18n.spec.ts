import { describe, expect, it } from 'vitest';
import { detectLocale, LOCALE_STORAGE_KEY } from '../i18n';

const storage = (saved: string | null) => ({
  getItem: (key: string) => (key === LOCALE_STORAGE_KEY ? saved : null),
});

describe('detectLocale', () => {
  it('prefers the saved choice', () => {
    expect(detectLocale(storage('fr'), ['en-US'])).toBe('fr');
  });

  it('uses the browser language when nothing is saved', () => {
    expect(detectLocale(storage(null), ['fr-CA', 'en'])).toBe('fr');
  });

  it('falls back to English for unsupported languages', () => {
    expect(detectLocale(storage(null), ['de-DE'])).toBe('en');
  });

  it('ignores an invalid saved value', () => {
    expect(detectLocale(storage('xx'), ['fr'])).toBe('fr');
  });

  it('falls back to English when the browser reports no language', () => {
    expect(detectLocale(storage(null), [])).toBe('en');
  });
});

describe('messages', () => {
  const keys = (o: object, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' && v !== null ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`],
    );

  it('has the same keys in English and French', async () => {
    const en = (await import('../i18n/locales/en.json')).default;
    const fr = (await import('../i18n/locales/fr.json')).default;
    expect(keys(fr).sort()).toEqual(keys(en).sort());
  });
});
