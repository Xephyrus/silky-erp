'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../features/auth/auth-provider';

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !session) {
      router.replace('/login');
    }
  }, [ready, session, router]);

  if (!ready) {
    return (
      <div className="page" style={{ padding: '2rem' }}>
        <p>加载会话…</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="page" style={{ padding: '2rem' }}>
        <p>正在跳转登录…</p>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
