'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';
import { canAccessPath, consoleRouteMeta } from './console-nav';
import { ConsoleNavIcon } from './console-icons';
import {
  CloseIcon,
  MoreHorizontalIcon,
  PinIcon,
  RefreshIcon,
} from './ui-icons';

type WorkTab = {
  path: string;
  fixed?: boolean;
};

type TabAction =
  | 'refresh'
  | 'pin'
  | 'close'
  | 'closeOthers'
  | 'closeLeft'
  | 'closeRight'
  | 'closeAll';

const STORAGE_KEY = 'silky-console-work-tabs-v1';
const HOME_PATH = '/';

function loadTabs(): WorkTab[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (row): row is WorkTab =>
          Boolean(row) &&
          typeof row === 'object' &&
          typeof (row as WorkTab).path === 'string' &&
          (row as WorkTab).path.startsWith('/'),
      )
      .map((row) => ({ path: row.path, fixed: Boolean(row.fixed) }));
  } catch {
    return [];
  }
}

function withHome(tabs: WorkTab[]): WorkTab[] {
  const home = tabs.find((tab) => tab.path === HOME_PATH);
  const rest = tabs.filter((tab) => tab.path !== HOME_PATH);
  return [
    home ? { ...home, fixed: true } : { path: HOME_PATH, fixed: true },
    ...rest.filter((tab) => tab.fixed),
    ...rest.filter((tab) => !tab.fixed),
  ];
}

export function WorkTabs({
  permissions,
}: {
  permissions?: readonly string[] | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();
  const [tabs, setTabs] = useState<WorkTab[]>([]);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    path: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = loadTabs().filter(
      (tab) => canAccessPath(tab.path, permissions) && consoleRouteMeta(tab.path),
    );
    setTabs(withHome(stored));
    setReady(true);
  }, [permissions]);

  useEffect(() => {
    if (!ready || !pathname) return;
    if (!canAccessPath(pathname, permissions) || !consoleRouteMeta(pathname)) {
      return;
    }
    setTabs((current) => {
      if (current.some((tab) => tab.path === pathname)) return current;
      return withHome([
        ...current,
        { path: pathname, fixed: pathname === HOME_PATH },
      ]);
    });
  }, [pathname, permissions, ready]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      /* ignore storage quota */
    }
  }, [tabs, ready]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ready]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[data-work-tab-active="true"]');
    if (!active) return;
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < el.scrollLeft) el.scrollLeft = left - 8;
    else if (right > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = right - el.clientWidth + 8;
    }
  }, [pathname, tabs.length]);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (contextRef.current && !contextRef.current.contains(target)) {
        setContextMenu(null);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const closable = (tab: WorkTab) =>
    tab.path !== HOME_PATH && !tab.fixed;

  const titleFor = (path: string) => {
    const meta = consoleRouteMeta(path);
    return meta ? t(meta.labelKey) : path;
  };

  const navigate = (path: string) => {
    if (path !== pathname) router.push(path);
    setMenuOpen(false);
    setContextMenu(null);
  };

  const closeTab = (path: string) => {
    const index = tabs.findIndex((tab) => tab.path === path);
    if (index < 0 || !closable(tabs[index]!)) return;
    const next = tabs.filter((tab) => tab.path !== path);
    setTabs(next);
    if (path === pathname) {
      const fallback = next[Math.min(index, next.length - 1)]?.path ?? HOME_PATH;
      router.push(fallback);
    }
  };

  const toggleFixed = (path: string) => {
    setTabs((current) => {
      const next = current.map((tab) =>
        tab.path === path ? { ...tab, fixed: !tab.fixed } : tab,
      );
      return withHome(next);
    });
  };

  const runAction = (action: TabAction, target = pathname) => {
    setMenuOpen(false);
    setContextMenu(null);
    const index = tabs.findIndex((tab) => tab.path === target);
    if (index < 0) return;
    if (action === 'refresh') {
      if (target !== pathname) router.push(target);
      else router.refresh();
      return;
    }
    if (action === 'pin') {
      toggleFixed(target);
      return;
    }
    if (action === 'close') {
      closeTab(target);
      return;
    }
    if (action === 'closeOthers') {
      const next = tabs.filter(
        (tab) => tab.path === target || !closable(tab),
      );
      setTabs(next);
      if (!next.some((tab) => tab.path === pathname)) router.push(target);
      return;
    }
    if (action === 'closeLeft') {
      const next = tabs.filter(
        (tab, i) => i >= index || !closable(tab),
      );
      setTabs(next);
      if (!next.some((tab) => tab.path === pathname)) router.push(target);
      return;
    }
    if (action === 'closeRight') {
      const next = tabs.filter(
        (tab, i) => i <= index || !closable(tab),
      );
      setTabs(next);
      if (!next.some((tab) => tab.path === pathname)) router.push(target);
      return;
    }
    if (action === 'closeAll') {
      const next = tabs.filter((tab) => !closable(tab));
      setTabs(next);
      router.push(next[0]?.path ?? HOME_PATH);
    }
  };

  const targets = useMemo(
    () => ({ active: pathname, context: contextMenu?.path }),
    [pathname, contextMenu?.path],
  );

  const menuItems: Array<{
    action: TabAction;
    label: string;
    divider?: boolean;
    disabled?: boolean;
  }> = [
    { action: 'refresh', label: t('shell.tabs.refresh') },
    {
      action: 'pin',
      label: t(
        tabs.find((tab) => tab.path === pathname)?.fixed
          ? 'shell.tabs.unpin'
          : 'shell.tabs.pin',
      ),
    },
    { action: 'closeOthers', label: t('shell.tabs.closeOthers'), divider: true },
    { action: 'closeLeft', label: t('shell.tabs.closeLeft') },
    { action: 'closeRight', label: t('shell.tabs.closeRight') },
    { action: 'closeAll', label: t('shell.tabs.closeAll') },
  ];

  if (!ready) return <div className="bg-background h-9 border-b md:h-10" />;

  return (
    <div className="bg-background relative flex h-9 w-full min-w-0 max-w-full shrink-0 items-center gap-1 border-b px-2 md:h-10 md:gap-1.5 md:px-2.5">
      <div
        ref={scrollRef}
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden scrollbar-none [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label={t('shell.tabs.label')}
      >
        {tabs.map((tab) => {
          const active = tab.path === pathname;
          const closeable = closable(tab);
          return (
            <div
              key={tab.path}
              data-work-tab-active={active ? 'true' : undefined}
              className={cn(
                'group/tab relative flex h-6.5 shrink-0 items-center rounded-md border transition-colors duration-150 md:h-7',
                active
                  ? 'border-primary/30 bg-accent text-accent-foreground'
                  : 'border-border/80 bg-muted/60 text-muted-foreground hover:border-primary/25 hover:text-foreground',
              )}
              onContextMenu={(event) => {
                event.preventDefault();
                setContextMenu({
                  x: Math.min(event.clientX, window.innerWidth - 180),
                  y: event.clientY,
                  path: tab.path,
                });
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="flex h-full min-w-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring md:gap-1.5 md:px-2 md:text-xs"
                onClick={() => navigate(tab.path)}
              >
                <ConsoleNavIcon
                  href={tab.path}
                  active={active}
                  className="size-3.5"
                />
                <span className="max-w-35 truncate">{titleFor(tab.path)}</span>
                {tab.fixed && tab.path !== HOME_PATH ? (
                  <PinIcon className="text-primary size-3 shrink-0" />
                ) : null}
              </button>
              {closeable ? (
                <button
                  type="button"
                  aria-label={`${t('shell.tabs.close')} ${titleFor(tab.path)}`}
                  title={t('shell.tabs.close')}
                  className="mr-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm opacity-55 transition-[background-color,opacity] hover:bg-foreground/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeTab(tab.path);
                  }}
                >
                  <CloseIcon className="size-3" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <div ref={menuRef} className="relative shrink-0">
        <button
          type="button"
          aria-label={t('shell.tabs.more')}
          title={t('shell.tabs.more')}
          aria-expanded={menuOpen}
          className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-7 items-center justify-center rounded-md border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <MoreHorizontalIcon className="size-4" />
        </button>
        {menuOpen ? (
          <div
            role="menu"
            className="bg-popover text-popover-foreground ring-foreground/10 absolute top-full right-0 z-50 mt-1 w-44 rounded-md p-1 shadow-md ring-1"
          >
            {menuItems.map((item) => (
              <div key={item.action}>
                {item.divider ? <div className="bg-border my-1 h-px" /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className="hover:bg-accent hover:text-accent-foreground flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors"
                  onClick={() => runAction(item.action, targets.active)}
                >
                  {item.action === 'refresh' ? (
                    <RefreshIcon className="size-3.5" />
                  ) : item.action === 'pin' ? (
                    <PinIcon className="size-3.5" />
                  ) : (
                    <CloseIcon className="size-3.5" />
                  )}
                  {item.label}
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {contextMenu ? (
        <div
          ref={contextRef}
          role="menu"
          className="bg-popover text-popover-foreground ring-foreground/10 fixed z-50 w-44 rounded-md p-1 shadow-md ring-1"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {menuItems.map((item) => {
            const target = tabs.find((tab) => tab.path === contextMenu.path);
            const label =
              item.action === 'pin' && target?.fixed
                ? t('shell.tabs.unpin')
                : item.action === 'pin'
                  ? t('shell.tabs.pin')
                  : item.label;
            return (
              <div key={item.action}>
                {item.divider ? <div className="bg-border my-1 h-px" /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className="hover:bg-accent hover:text-accent-foreground flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors"
                  onClick={() => runAction(item.action, contextMenu.path)}
                >
                  {item.action === 'refresh' ? (
                    <RefreshIcon className="size-3.5" />
                  ) : item.action === 'pin' ? (
                    <PinIcon className="size-3.5" />
                  ) : (
                    <CloseIcon className="size-3.5" />
                  )}
                  {label}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
