import { watch } from 'vue';
import { createI18n, useI18n } from 'vue-i18n';
import en from './locales/en.json';
import fr from './locales/fr.json';

export const SUPPORTED_LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Each language's name written in that language, as shown in the switcher. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
};

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'area.locale';

type MessageSchema = typeof en;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * The interface language as a supported locale, for API calls and translated
 * texts. Call it in a component's setup; the getter follows language changes.
 */
export function useLocale(): () => Locale {
  const { locale } = useI18n();
  return () => (isLocale(locale.value) ? locale.value : DEFAULT_LOCALE);
}

/** Saved choice first, then the browser language (French if it is French), then English. */
export function detectLocale(
  storage: Pick<Storage, 'getItem'> = window.localStorage,
  languages: readonly string[] = window.navigator.languages,
): Locale {
  const saved = storage.getItem(LOCALE_STORAGE_KEY);
  if (isLocale(saved)) return saved;
  const browser = languages[0]?.toLowerCase().split('-')[0];
  return isLocale(browser) ? browser : DEFAULT_LOCALE;
}

export function setupI18n(locale: Locale = detectLocale()) {
  const i18n = createI18n<[MessageSchema], Locale, false>({
    legacy: false,
    locale,
    fallbackLocale: DEFAULT_LOCALE,
    messages: { en, fr },
  });

  watch(
    i18n.global.locale,
    (current) => {
      document.documentElement.lang = current;
      window.localStorage.setItem(LOCALE_STORAGE_KEY, current);
    },
    { immediate: true },
  );

  return i18n;
}
