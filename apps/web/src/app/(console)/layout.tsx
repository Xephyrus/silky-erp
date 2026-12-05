'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../components/app-shell';
import { PageLoading } from '../../components/page-loading';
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
    return <PageLoading className="min-h-screen" label="正在恢复会话" />;
  }

  if (!session) {
    return <PageLoading className="min-h-screen" label="正在跳转登录" />;
  }

  return <AppShell>{children}</AppShell>;
}
