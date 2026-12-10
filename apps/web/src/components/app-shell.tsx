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
          <div className="text-muted-foreground pl-0.5 text-xs tracking-wide">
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
                  'rounded-lg px-3 py-2 text-sm transition-colors',
                  active
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent/80',
                )}
              >
                {t(item.labelKey)}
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
        <header className="bg-card/90 flex items-center justify-between gap-4 border-b px-5 backdrop-blur-sm">
          <span className="text-muted-foreground text-sm">
            {t('shell.opsConsole')}
          </span>
          <div className="flex items-center gap-3">
            <LocaleSwitcher />
            <ThemeToggle />
            <span className="text-muted-foreground mono text-xs sm:text-sm">
              {session?.email ?? '—'}
            </span>
            <Separator orientation="vertical" className="h-5" />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void (async () => {
                  await logout();
                  router.replace('/login');
                })();
              }}
            >
              {t('shell.logout')}
            </Button>
          </div>
        </header>
        <main className="min-h-0 min-w-0 overflow-y-auto overscroll-contain p-5 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
