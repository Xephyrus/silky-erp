import { describe, expect, it } from 'vitest';
import { resolveLocale } from './resolve-locale.js';
import { t } from './t.js';

describe('resolveLocale', () => {
  it('defaults to zh-CN', () => {
    expect(resolveLocale(undefined)).toBe('zh-CN');
    expect(resolveLocale(null)).toBe('zh-CN');
    expect(resolveLocale('')).toBe('zh-CN');
    expect(resolveLocale('fr-FR')).toBe('zh-CN');
  });

  it('maps zh* and en*', () => {
    expect(resolveLocale('zh')).toBe('zh-CN');
    expect(resolveLocale('zh-CN')).toBe('zh-CN');
    expect(resolveLocale('zh-Hans-CN')).toBe('zh-CN');
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('en-US,en;q=0.9')).toBe('en');
  });

  it('prefers the first matching tag', () => {
    expect(resolveLocale('en-US,zh-CN;q=0.8')).toBe('en');
    expect(resolveLocale('zh-CN,en;q=0.8')).toBe('zh-CN');
  });
});

describe('t', () => {
  it('translates and interpolates', () => {
    expect(t('zh-CN', 'shell.logout')).toBe('退出');
    expect(t('en', 'shell.logout')).toBe('Sign out');
  });

  it('falls back to zh-CN then key', () => {
    expect(t('en', 'missing.key')).toBe('missing.key');
  });
});
