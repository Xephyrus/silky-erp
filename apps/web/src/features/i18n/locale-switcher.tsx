'use client';

import { Button, cn } from '@silky/ui';
import type { Locale } from '@silky/i18n';
import { useLocale } from './locale-provider';
import { LanguageIcon } from '../../components/ui-icons';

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
      <LanguageIcon className="size-5" />
    </Button>
  );
}
