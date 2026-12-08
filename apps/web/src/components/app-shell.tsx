'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button, Separator, cn } from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';
import { BrandMark } from './brand-mark';
import { ThemeToggle } from './theme-toggle';

const nav = [
  { href: '/', label: '概览' },
  { href: '/organization', label: '组织权限' },
  { href: '/approvals', label: '审批' },
  { href: '/hr', label: '人事' },
  { href: '/inventory', label: '库存' },
  { href: '/manufacturing', label: '制造' },
  { href: '/purchase', label: '采购' },
  { href: '/sales', label: '销售' },
  { href: '/finance', label: '财务' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();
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
            运营工作台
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
                {item.label}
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
          <span className="text-muted-foreground text-sm">运营工作台</span>
          <div className="flex items-center gap-3">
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
              退出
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
