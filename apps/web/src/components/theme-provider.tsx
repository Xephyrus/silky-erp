'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';

const THEME_STORAGE_KEY = 'silky-erp-theme';
const THEME_SNAPSHOT_DURATION_MS = 600;

type ThemeTogglePoint = {
  clientX: number;
  clientY: number;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => { finished: Promise<void> };
};

type ThemeContextValue = {
  isDark: boolean;
  toggleTheme: (point?: ThemeTogglePoint) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, setIsDark] = useState(false);
  const snapshotTimer = useRef<number | null>(null);

  useEffect(() => {
    let savedTheme: string | null = null;
    try {
      savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch (error) {
      console.warn('Unable to read the saved theme preference.', error);
    }

    const savedIsDark = savedTheme === 'dark';
    document.documentElement.classList.toggle('dark', savedIsDark);
    setIsDark(savedIsDark);
  }, []);

  useEffect(
    () => () => {
      if (snapshotTimer.current !== null) {
        window.clearTimeout(snapshotTimer.current);
      }
    },
    [],
  );

  const toggleTheme = useCallback(
    (point?: ThemeTogglePoint) => {
      const nextIsDark = !isDark;
      const root = document.documentElement;

      const applyTheme = () => {
        flushSync(() => {
          root.classList.toggle('dark', nextIsDark);
          setIsDark(nextIsDark);
        });

        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, nextIsDark ? 'dark' : 'light');
        } catch (error) {
          console.error('Unable to save the theme preference.', error);
        }
      };

      const viewTransitionDocument = document as ViewTransitionDocument;
      const startViewTransition = viewTransitionDocument.startViewTransition;
      if (!startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyTheme();
        return;
      }

      const x = point?.clientX ?? window.innerWidth / 2;
      const y = point?.clientY ?? window.innerHeight / 2;
      const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );
      root.style.setProperty('--theme-transition-x', `${x}px`);
      root.style.setProperty('--theme-transition-y', `${y}px`);
      root.style.setProperty('--theme-transition-radius', `${radius}px`);

      if (snapshotTimer.current !== null) {
        window.clearTimeout(snapshotTimer.current);
      }
      root.classList.add('theme-snapshot');
      startViewTransition.call(viewTransitionDocument, applyTheme);
      snapshotTimer.current = window.setTimeout(() => {
        root.classList.remove('theme-snapshot');
        snapshotTimer.current = null;
      }, THEME_SNAPSHOT_DURATION_MS);
    },
    [isDark],
  );

  const value = useMemo(() => ({ isDark, toggleTheme }), [isDark, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
