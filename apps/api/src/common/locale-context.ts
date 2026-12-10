import { AsyncLocalStorage } from 'node:async_hooks';
import { DEFAULT_LOCALE, type Locale } from '@silky/i18n';

const storage = new AsyncLocalStorage<Locale>();

/** Request-scoped locale (works for unauthenticated routes). Defaults to zh-CN. */
export class LocaleContext {
  static run<T>(locale: Locale, fn: () => T): T {
    return storage.run(locale, fn);
  }

  /** Bind locale for the rest of the async request (middleware-safe). */
  static enter(locale: Locale): void {
    storage.enterWith(locale);
  }

  static currentLocale(): Locale {
    return storage.getStore() ?? DEFAULT_LOCALE;
  }
}

export type RequestWithLocale = {
  silkyLocale?: Locale;
  headers: { [key: string]: string | string[] | undefined };
};
