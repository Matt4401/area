import type { TranslatedText } from '@area/contracts';
import { DEFAULT_LOCALE, type Locale } from '.';

/** A connector text in the UI language, and the language it is really in. */
export interface Localized {
  text: string;
  /** Set only when the text fell back to English, for the element's `lang`. */
  lang?: Locale;
}

/** Connectors must give English and may give French: fall back to English when it is missing. */
export function localize(value: TranslatedText, locale: Locale): Localized {
  const text = value[locale];
  if (text !== undefined) return { text };
  return {
    text: value.en,
    lang: locale === DEFAULT_LOCALE ? undefined : DEFAULT_LOCALE,
  };
}
