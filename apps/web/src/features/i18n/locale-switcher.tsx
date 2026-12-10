'use client';

import { Button, cn } from '@silky/ui';
import type { Locale } from '@silky/i18n';
import { useLocale } from './locale-provider';

export function LocaleSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();

  function select(next: Locale) {
    if (next === locale) return;
    setLocale(next);
  }

  return (
    <div
      className={cn('flex items-center gap-1', className)}
      role="group"
      aria-label={t('common.language')}
    >
      <Button
        type="button"
        size="sm"
        variant={locale === 'zh-CN' ? 'secondary' : 'ghost'}
        onClick={() => select('zh-CN')}
      >
        {t('common.lang.zhCN')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant={locale === 'en' ? 'secondary' : 'ghost'}
        onClick={() => select('en')}
      >
        {t('common.lang.en')}
      </Button>
    </div>
  );
}
