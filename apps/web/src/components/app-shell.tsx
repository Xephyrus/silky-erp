'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';

const nav = [
  { href: '/', label: '概览' },
  { href: '/organization', label: '组织权限' },
  { href: '/inventory', label: '库存' },
  { href: '/purchase', label: '采购' },
  { href: '/sales', label: '销售' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useAuth();

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '240px 1fr',
        minHeight: '100vh',
      }}
    >
      <aside
        style={{
          borderRight: '1px solid var(--silky-color-border)',
          background: 'color-mix(in srgb, var(--silky-color-surface-raised) 88%, transparent)',
          padding: '1.25rem 1rem',
          display: 'grid',
          alignContent: 'start',
          gap: '1.5rem',
        }}
      >
        <div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-0.03em' }}>
            Silky ERP
          </div>
          <div style={{ color: 'var(--silky-color-muted)', fontSize: '0.85rem', marginTop: 4 }}>
            运营工作台
          </div>
        </div>
        <nav style={{ display: 'grid', gap: '0.35rem' }}>
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  padding: '0.55rem 0.7rem',
                  borderRadius: 'var(--silky-radius-sm)',
                  color: 'var(--silky-color-ink)',
                  background: active
                    ? 'color-mix(in srgb, var(--silky-color-brand) 16%, transparent)'
                    : 'transparent',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div style={{ display: 'grid', gridTemplateRows: '56px 1fr' }}>
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 1.25rem',
            borderBottom: '1px solid var(--silky-color-border)',
            background: 'color-mix(in srgb, var(--silky-color-surface-raised) 80%, transparent)',
            gap: '1rem',
          }}
        >
          <span style={{ color: 'var(--silky-color-muted)' }}>运营工作台</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span className="mono" style={{ color: 'var(--silky-color-muted)' }}>
              {session?.email ?? '—'}
            </span>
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
        <main style={{ padding: '1.25rem' }}>{children}</main>
      </div>
    </div>
  );
}
