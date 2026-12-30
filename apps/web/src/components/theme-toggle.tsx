'use client';

import { Button } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';
import { useTheme } from './theme-provider';
import { MoonIcon, SunIcon } from './ui-icons';

export function ThemeToggle() {
  const { isDark, toggleTheme } = useTheme();
  const t = useT();
  const theme = isDark ? t('shell.theme.light') : t('shell.theme.dark');
  const label = t('shell.theme.switchTo', { theme });

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="[view-transition-name:none]"
      onClick={(event) =>
        toggleTheme({
          clientX: event.clientX,
          clientY: event.clientY,
          currentTarget: event.currentTarget,
        })
      }
      aria-label={label}
      title={label}
    >
      {isDark ? <SunIcon className="size-5" /> : <MoonIcon className="size-5" />}
    </Button>
  );
}
