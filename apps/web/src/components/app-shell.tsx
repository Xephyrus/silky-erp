'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Button,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  cn,
} from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';
import { LocaleSwitcher } from '../features/i18n/locale-switcher';
import { useT } from '../features/i18n/locale-provider';
import {
  SHELL_MEDIA_QUERY,
  useMediaQuery,
} from '../hooks/use-media-query';
import { BrandMark } from './brand-mark';
import { filterConsoleNav, isPathUnder } from './console-nav';
import { ConsoleNavPanel } from './console-nav-panel';
import { LogoutIcon, MenuIcon } from './ui-icons';
import { ThemeToggle } from './theme-toggle';
import { WorkTabs } from './work-tabs';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();
  const t = useT();
  const isDesktop = useMediaQuery(SHELL_MEDIA_QUERY);
  const [routeBusy, setRouteBusy] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  /** Accordion: at most one module group open. */
  const [openGroupHref, setOpenGroupHref] = useState<string | null>(null);

  const navItems = useMemo(
    () => filterConsoleNav(session?.permissions),
    [session?.permissions],
  );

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

  // Close mobile drawer when crossing shell breakpoint either way.
  useEffect(() => {
    setNavOpen(false);
  }, [isDesktop]);

  // Close mobile drawer on route change.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  return (
    <div
      className={cn(
        'grid h-dvh overflow-hidden',
        'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]',
      )}
    >
      <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border sticky top-0 hidden h-full min-h-0 self-start flex-col overflow-hidden border-r p-3.5 lg:flex">
        <ConsoleNavPanel
          pathname={pathname}
          navItems={navItems}
          openGroupHref={openGroupHref}
          onOpenGroupChange={setOpenGroupHref}
        />
      </aside>

      <Sheet open={!isDesktop && navOpen} onOpenChange={setNavOpen}>
        <SheetContent
          side="left"
          showCloseButton
          className="bg-sidebar text-sidebar-foreground border-sidebar-border w-[min(100%,18rem)] gap-0 p-0 sm:max-w-72"
        >
          <SheetHeader className="border-sidebar-border/70 border-b px-3.5 py-3.5">
            <SheetTitle className="sr-only">{t('shell.opsConsole')}</SheetTitle>
            <SheetDescription className="sr-only">
              {t('shell.openNav')}
            </SheetDescription>
            <BrandMark size={36} wordmark="short" />
            <div className="text-muted-foreground pl-0.5 text-xs">
              {t('shell.opsConsole')}
            </div>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3.5 pt-3">
            <ConsoleNavPanel
              pathname={pathname}
              navItems={navItems}
              openGroupHref={openGroupHref}
              onOpenGroupChange={setOpenGroupHref}
              showBrand={false}
            />
          </div>
        </SheetContent>
      </Sheet>

      <div className="relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[52px_auto_minmax(0,1fr)] overflow-hidden">
        {routeBusy ? (
          <div
            className="bg-primary pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 origin-left animate-[silky-route-progress_0.52s_ease-out_forwards]"
            aria-hidden
          />
        ) : null}
        <header className="bg-muted flex min-w-0 items-center justify-between gap-2 border-b px-3 md:gap-4 md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label={navOpen ? t('shell.closeNav') : t('shell.openNav')}
              title={navOpen ? t('shell.closeNav') : t('shell.openNav')}
              onClick={() => setNavOpen(true)}
            >
              <MenuIcon className="size-5" />
            </Button>
            <span className="text-muted-foreground min-w-0 truncate text-[15px]">
              {t('shell.opsConsole')}
            </span>
          </div>
          <div className="flex min-w-0 items-center justify-end gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
            <span className="text-muted-foreground mono max-w-40 truncate text-xs max-md:hidden sm:text-sm">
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
        <main className="bg-background min-h-0 min-w-0 overflow-y-auto overscroll-contain p-3 md:p-5 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
