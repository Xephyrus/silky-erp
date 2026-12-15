'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../components/app-shell';
import { ConsoleAccessGate } from '../../components/console-access-gate';
import { PageLoading } from '../../components/page-loading';
import { useAuth } from '../../features/auth/auth-provider';
import { useT } from '../../features/i18n/locale-provider';

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const router = useRouter();
  const t = useT();

  useEffect(() => {
    if (ready && !session) {
      router.replace('/login');
    }
  }, [ready, session, router]);

  if (!ready) {
    return (
      <PageLoading
        className="min-h-screen"
        label={t('auth.login.restoringSession')}
      />
    );
  }

  if (!session) {
    return (
      <PageLoading
        className="min-h-screen"
        label={t('shell.redirectingToLogin')}
      />
    );
  }

  return (
    <AppShell>
      <ConsoleAccessGate>{children}</ConsoleAccessGate>
    </AppShell>
  );
}
