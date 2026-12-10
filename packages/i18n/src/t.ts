import { en } from './catalogs/en.js';
import { zhCN, type MessageKey } from './catalogs/zh-CN.js';
import { DEFAULT_LOCALE, type Locale } from './locales.js';

const catalogs: Record<Locale, Record<string, string>> = {
  'zh-CN': zhCN,
  en,
};

export type { MessageKey };

export function isMessageKey(value: string): value is MessageKey {
  return Object.prototype.hasOwnProperty.call(zhCN, value);
}

export function t(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const primary = catalogs[locale]?.[key];
  const fallback =
    primary ??
    (locale !== DEFAULT_LOCALE ? catalogs[DEFAULT_LOCALE]?.[key] : undefined) ??
    key;
  if (!params) return fallback;
  return fallback.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    return value == null ? `{${name}}` : String(value);
  });
}

/** Map @silky/common ErrorCode values to message keys. */
export const ERROR_CODE_KEYS: Record<string, MessageKey> = {
  UNAUTHORIZED: 'errors.unauthorized',
  FORBIDDEN: 'errors.forbidden',
  NOT_FOUND: 'errors.notFound',
  VALIDATION_FAILED: 'errors.validationFailed',
  TENANT_MISMATCH: 'errors.tenantMismatch',
  CONFLICT: 'errors.conflict',
  INSUFFICIENT_STOCK: 'errors.insufficientStock',
  INTERNAL: 'errors.internal',
};
