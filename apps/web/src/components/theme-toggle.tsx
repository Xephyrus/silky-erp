'use client';

import { Button } from '@silky/ui';
import { useTheme } from './theme-provider';

export function ThemeToggle() {
  const { isDark, toggleTheme } = useTheme();
  const targetTheme = isDark ? '浅色' : '深色';

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={(event) => toggleTheme(event)}
      aria-label={`切换到${targetTheme}主题`}
      title={`切换到${targetTheme}主题`}
    >
      {targetTheme}模式
    </Button>
  );
}
