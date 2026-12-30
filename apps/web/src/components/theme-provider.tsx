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
const THEME_SNAPSHOT_MS = 600;
const ORIGIN_PROBE_NAME = 'silky-theme-origin-probe';

type ThemeTogglePoint = {
  clientX: number;
  clientY: number;
  currentTarget?: EventTarget | null;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

type SnapshotFrame = {
  width: number;
  height: number;
  insetTop: number;
  insetLeft: number;
};

type ThemeContextValue = {
  isDark: boolean;
  toggleTheme: (point?: ThemeTogglePoint) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveRevealOrigin(point?: ThemeTogglePoint): { x: number; y: number } {
  const el = point?.currentTarget instanceof HTMLElement ? point.currentTarget : null;
  if (el) {
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  if (
    point &&
    Number.isFinite(point.clientX) &&
    Number.isFinite(point.clientY) &&
    (point.clientX > 0 || point.clientY > 0)
  ) {
    return { x: point.clientX, y: point.clientY };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/** % units avoid Chrome VT clip-path DPR skew (neo#17739). */
function toRevealPercents(
  x: number,
  y: number,
  radius: number,
  vw: number,
  vh: number,
): { xPct: number; yPct: number; radiusPct: number } {
  const ref = Math.hypot(vw, vh) / Math.SQRT2;
  return {
    xPct: (x / vw) * 100,
    yPct: (y / vh) * 100,
    radiusPct: (radius / ref) * 100,
  };
}

function setRevealVars(
  root: HTMLElement,
  xPct: number,
  yPct: number,
  radiusPct: number,
): void {
  root.style.setProperty('--theme-transition-x', `${xPct}%`);
  root.style.setProperty('--theme-transition-y', `${yPct}%`);
  root.style.setProperty('--theme-transition-radius', `${radiusPct}%`);
}

/**
 * Bake coords into @keyframes — VT pseudos often ignore CSS vars from `html`.
 */
function installRevealKeyframes(xPct: number, yPct: number, radiusPct: number): () => void {
  document.querySelectorAll('style[data-silky-theme-reveal]').forEach((node) => node.remove());
  const style = document.createElement('style');
  style.dataset.silkyThemeReveal = '';
  style.textContent = `@keyframes silky-theme-reveal {
  from { clip-path: circle(0% at ${xPct}% ${yPct}%); }
  to { clip-path: circle(${radiusPct}% at ${xPct}% ${yPct}%); }
}`;
  document.head.appendChild(style);
  return () => style.remove();
}

function applyReveal(
  root: HTMLElement,
  x: number,
  y: number,
  frame: { width: number; height: number },
): () => void {
  const radius = Math.hypot(
    Math.max(x, frame.width - x),
    Math.max(y, frame.height - y),
  );
  const pct = toRevealPercents(x, y, radius, frame.width, frame.height);
  setRevealVars(root, pct.xPct, pct.yPct, pct.radiusPct);
  return installRevealKeyframes(pct.xPct, pct.yPct, pct.radiusPct);
}

function mountOriginProbe(): HTMLDivElement {
  const probe = document.createElement('div');
  probe.dataset.silkyThemeOriginProbe = '';
  probe.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'width:1px',
    'height:1px',
    'opacity:0',
    'pointer-events:none',
    `view-transition-name:${ORIGIN_PROBE_NAME}`,
  ].join(';');
  document.documentElement.appendChild(probe);
  return probe;
}

function readPseudoTranslate(pseudo: string): { x: number; y: number } | null {
  try {
    const transform = getComputedStyle(document.documentElement, pseudo).transform;
    if (!transform || transform === 'none') return null;
    const matrix = new DOMMatrix(transform);
    if (!Number.isFinite(matrix.e) || !Number.isFinite(matrix.f)) return null;
    return { x: matrix.e, y: matrix.f };
  } catch {
    return null;
  }
}

function readAnimKeyframeTransform(pseudo: string): { x: number; y: number } | null {
  for (const anim of document.getAnimations()) {
    const effect = anim.effect;
    if (!(effect instanceof KeyframeEffect) || effect.pseudoElement !== pseudo) continue;
    const transform = effect.getKeyframes()[0]?.transform;
    if (typeof transform !== 'string' || transform === 'none') continue;
    try {
      const matrix = new DOMMatrix(transform);
      return { x: matrix.e, y: matrix.f };
    } catch {
      return null;
    }
  }
  return null;
}

function readAnimKeyframeSize(pseudo: string): { width: number; height: number } | null {
  for (const anim of document.getAnimations()) {
    const effect = anim.effect;
    if (!(effect instanceof KeyframeEffect) || effect.pseudoElement !== pseudo) continue;
    const frame = effect.getKeyframes()[0];
    const width = parseFloat(String(frame?.width ?? ''));
    const height = parseFloat(String(frame?.height ?? ''));
    if (width > 0 && height > 0) return { width: Math.round(width), height: Math.round(height) };
  }
  return null;
}

/**
 * Layout viewport → Snapshot Containing Block.
 * Top URL bar ⇒ insetTop > 0; bottom-only chrome (Quark) ⇒ SCB ≈ layout, gap 0.
 */
function readSnapshotFrame(): SnapshotFrame {
  const layoutW = window.innerWidth;
  const layoutH = window.innerHeight;
  const groupCs = getComputedStyle(document.documentElement, '::view-transition-group(root)');
  const vtCs = getComputedStyle(document.documentElement, '::view-transition');

  const fromStyle = {
    width: Math.round(parseFloat(groupCs.width) || parseFloat(vtCs.width) || 0),
    height: Math.round(parseFloat(groupCs.height) || parseFloat(vtCs.height) || 0),
  };
  const fromAnim = readAnimKeyframeSize('::view-transition-group(root)');
  const width = Math.max(layoutW, fromStyle.width || fromAnim?.width || layoutW);
  const height = Math.max(layoutH, fromStyle.height || fromAnim?.height || layoutH);

  const probePseudo = `::view-transition-group(${ORIGIN_PROBE_NAME})`;
  const probe =
    readPseudoTranslate(probePseudo) ?? readAnimKeyframeTransform(probePseudo);

  let insetTop = probe && probe.y > 0.5 ? Math.round(probe.y) : 0;
  let insetLeft = probe && probe.x > 0.5 ? Math.round(probe.x) : 0;

  const gapY = Math.max(0, height - layoutH);
  const gapX = Math.max(0, width - layoutW);
  // Probe often flat while SCB is still taller (top bar in snapshot). Quark: gap 0.
  if (insetTop < 1 && gapY > 1) insetTop = gapY;
  if (insetLeft < 1 && gapX > 1) insetLeft = gapX;
  if (gapY > 0) insetTop = Math.min(insetTop, gapY);
  if (gapX > 0) insetLeft = Math.min(insetLeft, gapX);

  return { width, height, insetTop, insetLeft };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, setIsDark] = useState(false);
  const snapshotTimer = useRef<number | null>(null);
  const cleanupKeyframes = useRef<(() => void) | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);

  const clearRevealArtifacts = useCallback(() => {
    probeRef.current?.remove();
    probeRef.current = null;
    cleanupKeyframes.current?.();
    cleanupKeyframes.current = null;
    document.documentElement.classList.remove('theme-snapshot');
    if (snapshotTimer.current !== null) {
      window.clearTimeout(snapshotTimer.current);
      snapshotTimer.current = null;
    }
    busyRef.current = false;
  }, []);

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

  useEffect(() => () => clearRevealArtifacts(), [clearRevealArtifacts]);

  const toggleTheme = useCallback(
    (point?: ThemeTogglePoint) => {
      if (busyRef.current) return;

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

      const doc = document as ViewTransitionDocument;
      const startViewTransition = doc.startViewTransition;
      if (!startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyTheme();
        return;
      }

      const layoutW = window.innerWidth;
      const layoutH = window.innerHeight;
      if (layoutW <= 0 || layoutH <= 0) {
        applyTheme();
        return;
      }

      busyRef.current = true;
      const { x, y } = resolveRevealOrigin(point);
      cleanupKeyframes.current?.();
      cleanupKeyframes.current = applyReveal(root, x, y, {
        width: layoutW,
        height: layoutH,
      });

      root.classList.add('theme-snapshot');
      probeRef.current?.remove();
      probeRef.current = mountOriginProbe();

      let transition: { ready: Promise<void>; finished: Promise<void> };
      try {
        transition = startViewTransition.call(doc, applyTheme);
      } catch {
        clearRevealArtifacts();
        applyTheme();
        return;
      }

      // Refine circle origin once SCB size / top-bar inset are known.
      void transition.ready
        .then(() => {
          const snap = readSnapshotFrame();
          if (
            snap.insetTop < 1 &&
            snap.insetLeft < 1 &&
            snap.width === layoutW &&
            snap.height === layoutH
          ) {
            return;
          }
          cleanupKeyframes.current?.();
          cleanupKeyframes.current = applyReveal(
            root,
            x + snap.insetLeft,
            y + snap.insetTop,
            snap,
          );
        })
        .catch(() => {
          /* VT aborted — theme already applied via update callback or skipped. */
        });

      // theme-snapshot / probe stay until THEME_SNAPSHOT_MS (covers the 500ms reveal).
      snapshotTimer.current = window.setTimeout(() => {
        clearRevealArtifacts();
      }, THEME_SNAPSHOT_MS);
    },
    [isDark, clearRevealArtifacts],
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
