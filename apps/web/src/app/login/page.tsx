'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from '@silky/ui';
import { ApiError } from '../../lib/api';
import { BrandMark } from '../../components/brand-mark';
import { LoginLockIcon } from '../../components/console-icons';
import { PageLoading } from '../../components/page-loading';
import { ThemeToggle } from '../../components/theme-toggle';
import { useAuth } from '../../features/auth/auth-provider';
import { LocaleSwitcher } from '../../features/i18n/locale-switcher';
import { useT } from '../../features/i18n/locale-provider';

export default function LoginPage() {
  const { session, ready, login } = useAuth();
  const router = useRouter();
  const t = useT();
  const [email, setEmail] = useState('admin@silky.local');
  const [password, setPassword] = useState('admin123456');
  const [tenantSlug, setTenantSlug] = useState('demo');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (ready && session) {
      router.replace('/');
    }
  }, [ready, session, router]);

  async function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password, tenantSlug.trim() || 'demo');
      router.replace('/');
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('auth.login.failed');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!ready || session) {
    return (
      <PageLoading
        className="min-h-screen"
        label={
          session
            ? t('auth.login.enteringConsole')
            : t('auth.login.restoringSession')
        }
      />
    );
  }

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-x-hidden p-3 md:p-6">
      <div className="absolute top-3 right-3 flex items-center gap-2 md:top-6 md:right-6">
        <LocaleSwitcher />
        <ThemeToggle />
      </div>
      <div className="grid w-full max-w-md min-w-0 gap-4 md:gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandMark size={56} wordmark={false} priority />
          <div>
            <div className="text-foreground inline-flex items-center justify-center gap-2 text-xl font-medium tracking-tight md:text-2xl">
              <LoginLockIcon className="size-5 shrink-0" />
              Silky ERP
            </div>
            <p className="text-muted-foreground mt-1 text-sm text-balance">
              {t('auth.login.tagline')}
            </p>
          </div>
        </div>
        <Card className="w-full min-w-0 gap-0 py-0">
          <CardHeader className="sr-only">
            <CardTitle>{t('auth.login.title')}</CardTitle>
            <CardDescription>{t('auth.login.description')}</CardDescription>
          </CardHeader>
          <form onSubmit={onSubmit} className="flex flex-col">
            <CardContent className="px-4 pt-5 pb-4 md:px-6 md:pt-6 md:pb-5">
              <FieldGroup className="gap-5 md:gap-6">
                <Field>
                  <FieldLabel htmlFor="tenant">{t('auth.login.tenant')}</FieldLabel>
                  <Input
                    id="tenant"
                    value={tenantSlug}
                    onChange={(e) => setTenantSlug(e.target.value)}
                    autoComplete="organization"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="email">{t('auth.login.email')}</FieldLabel>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">
                    {t('auth.login.password')}
                  </FieldLabel>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </Field>
                {error ? (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
              </FieldGroup>
            </CardContent>
            <CardFooter className="flex flex-col items-stretch gap-3.5 px-4 pt-4 pb-5 md:px-6 md:pt-5 md:pb-6">
              <Button type="submit" disabled={submitting}>
                {submitting ? <Spinner data-icon="inline-start" /> : null}
                {submitting
                  ? t('auth.login.submitting')
                  : t('auth.login.submit')}
              </Button>
              <p className="text-muted-foreground text-pretty text-center text-xs leading-relaxed">
                {t('auth.login.demoHint')}
              </p>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  );
}
