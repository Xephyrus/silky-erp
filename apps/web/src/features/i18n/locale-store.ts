import {
  DEFAULT_LOCALE,
  isLocale,
  type Locale,
} from '@silky/i18n';

export const LOCALE_STORAGE_KEY = 'silky.locale';

let currentLocale: Locale = DEFAULT_LOCALE;
const listeners = new Set<(locale: Locale) => void>();

export function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw && isLocale(raw)) return raw;
  } catch {
    // ignore storage failures
  }
  return DEFAULT_LOCALE;
}

export function getClientLocale(): Locale {
  return currentLocale;
}

export function setClientLocale(locale: Locale): void {
  currentLocale = locale;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
    document.documentElement.lang = locale;
  }
  for (const listener of listeners) {
    listener(locale);
  }
}

export function hydrateClientLocale(): Locale {
  const locale = readStoredLocale();
  currentLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
  return locale;
}

export function subscribeClientLocale(
  listener: (locale: Locale) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
