'use client';

import { Button } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';
import { useTheme } from './theme-provider';

export function ThemeToggle() {
  const { isDark, toggleTheme } = useTheme();
  const t = useT();
  const theme = isDark ? t('shell.theme.light') : t('shell.theme.dark');

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={(event) => toggleTheme(event)}
      aria-label={t('shell.theme.switchTo', { theme })}
      title={t('shell.theme.switchTo', { theme })}
    >
      {t('shell.theme.mode', { theme })}
    </Button>
  );
}
