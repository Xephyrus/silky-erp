import { describe, expect, it } from 'vitest';
import { t } from './t.js';

describe('t', () => {
  it('returns zh-CN catalog strings', () => {
    expect(t('zh-CN', 'shell.logout')).toBe('退出');
  });

  it('returns en catalog strings', () => {
    expect(t('en', 'shell.logout')).toBe('Sign out');
  });

  it('falls back to zh-CN then key', () => {
    expect(t('en', 'missing.key.never')).toBe('missing.key.never');
  });

  it('interpolates params', () => {
    // reuse a static string by temporarily asserting replace behavior via fake key fallback
    expect(t('en', 'Hello {name}', { name: 'Silky' })).toBe('Hello Silky');
  });

  it('interpolates org.codeExists in zh-CN and en', () => {
    expect(t('zh-CN', 'org.codeExists', { code: 'HQ' })).toBe(
      '组织编码已存在：HQ',
    );
    expect(t('en', 'org.codeExists', { code: 'HQ' })).toBe(
      'Organization code already exists: HQ',
    );
  });
});
