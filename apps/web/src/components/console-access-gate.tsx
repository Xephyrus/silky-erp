'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@silky/ui';
import { useAuth } from '../features/auth/auth-provider';
import { useT } from '../features/i18n/locale-provider';
import {
  canAccessPath,
  fallbackAllowedHref,
  firstAllowedChildHref,
} from './console-nav';
import { PageLoading } from './page-loading';

/**
 * Enforces console route access from session permission codes.
 * Unauthorized deep links redirect to the nearest allowed page.
 */
export function ConsoleAccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, ready } = useAuth();
  const t = useT();

  const permissions = session?.permissions;
  const allowed = useMemo(
    () => canAccessPath(pathname, permissions),
    [pathname, permissions],
  );

  const redirectTo = useMemo(() => {
    if (allowed) return null;
    return fallbackAllowedHref(pathname, permissions);
  }, [allowed, pathname, permissions]);

  useEffect(() => {
    if (!ready || !session || allowed || !redirectTo) return;
    if (redirectTo === pathname) return;
    router.replace(redirectTo);
  }, [ready, session, allowed, redirectTo, pathname, router]);

  if (!ready || !session) {
    return (
      <PageLoading
        className="min-h-[40vh]"
        label={t('auth.login.restoringSession')}
      />
    );
  }

  if (!allowed) {
    return (
      <div className="flex min-h-[40vh] flex-col items-start justify-center gap-3">
        <h1 className="text-foreground m-0 text-lg font-semibold">
          {t('shell.accessDenied.title')}
        </h1>
        <p className="text-muted-foreground m-0 max-w-prose text-sm leading-relaxed">
          {t('shell.accessDenied.description')}
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.replace(redirectTo ?? '/')}
        >
          {t('shell.accessDenied.back')}
        </Button>
      </div>
    );
  }

  return children;
}

/** Client redirect for module index routes (`/hr` → first allowed child). */
export function ConsoleModuleRedirect({ groupHref }: { groupHref: string }) {
  const router = useRouter();
  const { session, ready } = useAuth();
  const t = useT();

  useEffect(() => {
    if (!ready || !session) return;
    const target =
      firstAllowedChildHref(groupHref, session.permissions) ??
      fallbackAllowedHref(groupHref, session.permissions);
    router.replace(target);
  }, [ready, session, groupHref, router]);

  return (
    <PageLoading className="min-h-[40vh]" label={t('common.loading')} />
  );
}
