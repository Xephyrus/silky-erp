'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LOCALE,
  LOCALES,
  t as translate,
  type Locale,
  type MessageKey,
} from '@silky/i18n';
import {
  getClientLocale,
  hydrateClientLocale,
  setClientLocale,
  subscribeClientLocale,
} from './locale-store';

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (
    key: MessageKey | string,
    params?: Record<string, string | number>,
  ) => string;
  locales: readonly Locale[];
};

const LocaleReactContext = createContext<LocaleContextValue | null>(null);

function useLocaleSnapshot(): Locale {
  return useSyncExternalStore(
    subscribeClientLocale,
    getClientLocale,
    () => DEFAULT_LOCALE,
  );
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const locale = useLocaleSnapshot();

  useEffect(() => {
    hydrateClientLocale();
    setReady(true);
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: setClientLocale,
      t: (key, params) => translate(locale, key, params),
      locales: LOCALES,
    }),
    [locale],
  );

  // Avoid flashing wrong language before hydration from localStorage.
  if (!ready && typeof window !== 'undefined') {
    // still render children; store starts at DEFAULT until hydrate
  }

  return (
    <LocaleReactContext.Provider value={value}>
      {children}
    </LocaleReactContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleReactContext);
  if (!ctx) {
    throw new Error('useLocale must be used within LocaleProvider');
  }
  return ctx;
}

export function useT() {
  return useLocale().t;
}
