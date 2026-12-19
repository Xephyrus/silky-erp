'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Separator,
  cn,
} from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';
import { LocaleSwitcher } from '../features/i18n/locale-switcher';
import { useT } from '../features/i18n/locale-provider';
import { BrandMark } from './brand-mark';
import { ConsoleNavIcon, LogoutIcon } from './console-icons';
import { filterConsoleNav, isPathUnder } from './console-nav';
import { ThemeToggle } from './theme-toggle';
import { ChevronDownIcon } from './ui-icons';
import { WorkTabs } from './work-tabs';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar';

const leafLinkClass = (active: boolean) =>
  cn(
    'group relative flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[15px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    'before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:origin-center before:scale-y-0 before:rounded-sm before:bg-primary before:transition-transform before:duration-200 before:ease-out motion-reduce:before:transition-none',
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium before:scale-y-100'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

const groupTriggerClass = (active: boolean) =>
  cn(
    'group flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2.5 text-[15px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    active
      ? 'bg-sidebar-accent/65 text-sidebar-accent-foreground font-medium'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

const childLinkClass = (active: boolean) =>
  cn(
    'flex cursor-pointer items-center rounded-md px-3 py-2 text-[14px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();
  const t = useT();
  const [routeBusy, setRouteBusy] = useState(false);
  /** Accordion: at most one module group open. */
  const [openGroupHref, setOpenGroupHref] = useState<string | null>(null);

  const navItems = useMemo(() => filterConsoleNav(session?.permissions), [session?.permissions]);

  useEffect(() => {
    setRouteBusy(true);
    const timer = window.setTimeout(() => setRouteBusy(false), 520);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    const activeGroup = navItems.find(
      (item) => item.kind === 'group' && isPathUnder(pathname, item.href),
    );
    setOpenGroupHref(activeGroup?.kind === 'group' ? activeGroup.href : null);
  }, [pathname, navItems]);

  return (
    <div className="grid h-dvh grid-cols-[240px_minmax(0,1fr)] overflow-hidden">
      <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border sticky top-0 flex h-full min-h-0 self-start flex-col gap-4 overflow-y-auto overscroll-contain border-r p-3.5">
        <div className="border-sidebar-border/70 flex flex-col gap-1.5 border-b px-1.5 pb-4">
          <BrandMark size={36} wordmark="short" priority />
          <div className="text-muted-foreground pl-0.5 text-xs">{t('shell.opsConsole')}</div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label={t('shell.opsConsole')}>
          {navItems.map((item) => {
            if (item.kind === 'leaf') {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={leafLinkClass(active)}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="inline-flex size-5 shrink-0 items-center justify-center">
                    <ConsoleNavIcon
                      href={item.href}
                      active={active}
                      className="transition-colors duration-200 ease-out motion-reduce:transition-none"
                    />
                  </span>
                  <span className="pt-px">{t(item.labelKey)}</span>
                </Link>
              );
            }

            const groupActive = isPathUnder(pathname, item.href);
            const open = openGroupHref === item.href;

            return (
              <Collapsible
                key={item.href}
                open={open}
                onOpenChange={(nextOpen) => setOpenGroupHref(nextOpen ? item.href : null)}
              >
                <CollapsibleTrigger className={groupTriggerClass(groupActive)}>
                  <span className="flex items-center gap-2.5">
                    <span className="inline-flex size-5 shrink-0 items-center justify-center">
                      <ConsoleNavIcon
                        href={item.href}
                        active={groupActive}
                        className="transition-colors duration-200 ease-out motion-reduce:transition-none"
                      />
                    </span>
                    <span className="pt-px">{t(item.labelKey)}</span>
                  </span>
                  <ChevronDownIcon
                    className={cn(
                      'size-4 shrink-0 transition-[transform,color] duration-300 ease-out motion-reduce:transition-none',
                      groupActive ? 'text-primary' : 'text-muted-foreground',
                      open && 'rotate-180',
                    )}
                  />
                </CollapsibleTrigger>
                <CollapsibleContent className="sidebar-group-panel duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none">
                  <div className="border-sidebar-border/80 relative ml-4 flex flex-col gap-0.5 border-l py-1 pl-3">
                    {item.children.map((child) => {
                      const childActive = pathname === child.href;
                      return (
                        <Link
                          key={child.href}
                          href={child.href}
                          className={childLinkClass(childActive)}
                          aria-current={childActive ? 'page' : undefined}
                        >
                          {t(child.labelKey)}
                        </Link>
                      );
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </nav>
        <div className="text-muted-foreground border-sidebar-border/60 mt-auto border-t px-1.5 pt-3 text-[11px] leading-snug">
          Silky ERP
        </div>
      </aside>
      <div className="relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[52px_auto_minmax(0,1fr)] overflow-hidden">
        {routeBusy ? (
          <div
            className="bg-primary pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 origin-left animate-[silky-route-progress_0.52s_ease-out_forwards]"
            aria-hidden
          />
        ) : null}
        <header className="bg-muted flex min-w-0 items-center justify-between gap-4 border-b px-5">
          <span className="text-muted-foreground min-w-0 truncate text-[15px]">
            {t('shell.opsConsole')}
          </span>
          <div className="flex min-w-0 items-center justify-end gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
            <span className="text-muted-foreground mono max-w-40 truncate text-xs sm:text-sm">
              {session?.email ?? '—'}
            </span>
            <span className="flex items-center">
              <Separator orientation="vertical" className="h-5" />
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('shell.logout')}
              title={t('shell.logout')}
              onClick={() => {
                void (async () => {
                  await logout();
                  router.replace('/login');
                })();
              }}
            >
              <LogoutIcon className="size-5" />
            </Button>
          </div>
        </header>
        <WorkTabs permissions={session?.permissions} />
        <main className="bg-background min-h-0 min-w-0 overflow-y-auto overscroll-contain p-5 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
