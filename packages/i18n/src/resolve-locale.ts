import { DEFAULT_LOCALE, isLocale, type Locale } from './locales.js';

/**
 * Parse Accept-Language (or a bare locale tag) into a Silky locale.
 * `zh*` → zh-CN, `en*` → en; unrecognized / empty → zh-CN.
 */
export function resolveLocale(header?: string | null): Locale {
  if (header == null) return DEFAULT_LOCALE;
  const raw = String(header).trim();
  if (!raw) return DEFAULT_LOCALE;

  const parts = raw.split(',');
  for (const part of parts) {
    const tag = part.split(';')[0]?.trim().toLowerCase();
    if (!tag) continue;
    if (tag === 'zh-cn' || tag === 'zh') return 'zh-CN';
    if (tag.startsWith('zh-')) return 'zh-CN';
    if (tag === 'en' || tag.startsWith('en-')) return 'en';
    // Exact match after normalizing case for known locales
    if (tag === 'zh-cn') return 'zh-CN';
    const asIs = part.split(';')[0]?.trim() ?? '';
    if (isLocale(asIs)) return asIs;
  }
  return DEFAULT_LOCALE;
}
