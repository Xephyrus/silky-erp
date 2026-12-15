'use client';

import { LanguageIcon } from '@heroicons/react/24/outline';
import { Button, cn } from '@silky/ui';
import type { Locale } from '@silky/i18n';
import { useLocale } from './locale-provider';

export function LocaleSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();
  const next: Locale = locale === 'zh-CN' ? 'en' : 'zh-CN';
  const label = t('common.language');
  const nextLabel =
    next === 'zh-CN' ? t('common.lang.zhCN') : t('common.lang.en');

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={cn(className)}
      aria-label={`${label}: ${nextLabel}`}
      title={`${label}: ${nextLabel}`}
      onClick={() => setLocale(next)}
    >
      <LanguageIcon aria-hidden />
    </Button>
  );
}
