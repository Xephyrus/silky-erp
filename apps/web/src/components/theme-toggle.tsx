'use client';

import { MoonIcon, SunIcon } from '@heroicons/react/24/outline';
import { Button } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';
import { useTheme } from './theme-provider';

export function ThemeToggle() {
  const { isDark, toggleTheme } = useTheme();
  const t = useT();
  const theme = isDark ? t('shell.theme.light') : t('shell.theme.dark');
  const label = t('shell.theme.switchTo', { theme });

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={(event) => toggleTheme(event)}
      aria-label={label}
      title={label}
    >
      {isDark ? <SunIcon aria-hidden /> : <MoonIcon aria-hidden />}
    </Button>
  );
}
