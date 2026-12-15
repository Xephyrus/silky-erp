'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button, Separator, cn } from '@silky/ui';
import type { MessageKey } from '@silky/i18n';
import { useAuth } from '../features/auth/auth-provider';
import { LocaleSwitcher } from '../features/i18n/locale-switcher';
import { useT } from '../features/i18n/locale-provider';
import { BrandMark } from './brand-mark';
import { ConsoleNavIcon, LogoutIcon } from './console-icons';
import { ThemeToggle } from './theme-toggle';

const nav: Array<{ href: string; labelKey: MessageKey }> = [
  { href: '/', labelKey: 'shell.nav.overview' },
  { href: '/organization', labelKey: 'shell.nav.organization' },
  { href: '/approvals', labelKey: 'shell.nav.approvals' },
  { href: '/hr', labelKey: 'shell.nav.hr' },
  { href: '/inventory', labelKey: 'shell.nav.inventory' },
  { href: '/manufacturing', labelKey: 'shell.nav.manufacturing' },
  { href: '/purchase', labelKey: 'shell.nav.purchase' },
  { href: '/sales', labelKey: 'shell.nav.sales' },
  { href: '/finance', labelKey: 'shell.nav.finance' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();
  const t = useT();
  const [routeBusy, setRouteBusy] = useState(false);

  useEffect(() => {
    setRouteBusy(true);
    const timer = window.setTimeout(() => setRouteBusy(false), 520);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <div className="grid h-dvh grid-cols-[240px_minmax(0,1fr)] overflow-hidden">
      <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border sticky top-0 flex h-full min-h-0 self-start flex-col gap-6 overflow-y-auto border-r p-4">
        <div className="flex flex-col gap-1.5 px-1">
          <BrandMark size={36} wordmark="short" priority />
          <div className="text-muted-foreground pl-0.5 text-xs">
            {t('shell.opsConsole')}
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-md border-l-2 px-3 py-2.5 text-[15px] leading-none transition-colors',
                  active
                    ? 'border-primary bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                    : 'border-transparent text-sidebar-foreground hover:bg-[color-mix(in_srgb,var(--foreground)_14%,transparent)] hover:text-foreground',
                )}
              >
                <span className="inline-flex size-5 shrink-0 items-center justify-center">
                  <ConsoleNavIcon href={item.href} active={active} />
                </span>
                <span className="pt-px">{t(item.labelKey)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="text-muted-foreground mt-auto px-1 text-[11px] leading-snug">
          Silky ERP
        </div>
      </aside>
      <div className="relative grid min-h-0 min-w-0 grid-rows-[52px_minmax(0,1fr)] overflow-hidden">
        {routeBusy ? (
          <div
            className="bg-primary pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 origin-left animate-[silky-route-progress_0.52s_ease-out_forwards]"
            aria-hidden
          />
        ) : null}
        <header className="bg-muted flex items-center justify-between gap-4 border-b px-5">
          <span className="text-muted-foreground text-[15px]">
            {t('shell.opsConsole')}
          </span>
          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <ThemeToggle />
            <span className="text-muted-foreground mono text-xs sm:text-sm">
              {session?.email ?? '—'}
            </span>
            <Separator orientation="vertical" className="h-5" />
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
              <LogoutIcon />
            </Button>
          </div>
        </header>
        <main className="bg-background min-h-0 min-w-0 overflow-y-auto overscroll-contain p-5 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
