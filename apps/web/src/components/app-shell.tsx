'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button, Separator, cn } from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';

const nav = [
  { href: '/', label: '概览' },
  { href: '/organization', label: '组织权限' },
  { href: '/inventory', label: '库存' },
  { href: '/purchase', label: '采购' },
  { href: '/sales', label: '销售' },
  { href: '/finance', label: '财务' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();

  return (
    <div className="grid min-h-screen grid-cols-[240px_1fr]">
      <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border flex flex-col gap-6 border-r p-4">
        <div className="flex flex-col gap-1 px-1">
          <div className="text-xl font-bold tracking-tight">Silky ERP</div>
          <div className="text-muted-foreground text-sm">运营工作台</div>
        </div>
        <nav className="flex flex-col gap-1">
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'rounded-md px-3 py-2 text-sm transition-colors',
                  active
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent/70',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="grid grid-rows-[56px_1fr]">
        <header className="bg-card/80 flex items-center justify-between gap-4 border-b px-5 backdrop-blur-sm">
          <span className="text-muted-foreground text-sm">运营工作台</span>
          <div className="flex items-center gap-3">
            <span className="text-muted-foreground mono text-sm">{session?.email ?? '—'}</span>
            <Separator orientation="vertical" className="h-5" />
            <Button
              variant="ghost"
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
        <main className="p-5">{children}</main>
      </div>
    </div>
  );
}
