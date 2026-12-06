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
import { PageLoading } from '../../components/page-loading';
import { ThemeToggle } from '../../components/theme-toggle';
import { useAuth } from '../../features/auth/auth-provider';

export default function LoginPage() {
  const { session, ready, login } = useAuth();
  const router = useRouter();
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
            : '登录失败';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!ready || session) {
    return <PageLoading className="min-h-screen" label={session ? '正在进入工作台' : '正在恢复会话'} />;
  }

  return (
    <div className="relative grid min-h-screen place-items-center p-6">
      <div className="absolute right-6 top-6">
        <ThemeToggle />
      </div>
      <div className="grid w-full max-w-md gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandMark size={64} wordmark={false} priority />
          <div>
            <div className="text-foreground text-2xl font-semibold tracking-tight">
              Silky ERP
            </div>
            <p className="text-muted-foreground mt-1 text-sm">登录运营工作台</p>
          </div>
        </div>
        <Card className="w-full shadow-sm">
          <CardHeader className="sr-only">
            <CardTitle>登录</CardTitle>
            <CardDescription>使用租户账号进入工作台</CardDescription>
          </CardHeader>
          <form onSubmit={onSubmit}>
            <CardContent className="pt-6">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="tenant">租户 slug</FieldLabel>
                  <Input
                    id="tenant"
                    value={tenantSlug}
                    onChange={(e) => setTenantSlug(e.target.value)}
                    autoComplete="organization"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="email">邮箱</FieldLabel>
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
                  <FieldLabel htmlFor="password">密码</FieldLabel>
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
            <CardFooter className="flex flex-col items-stretch gap-3">
              <Button type="submit" disabled={submitting}>
                {submitting ? <Spinner data-icon="inline-start" /> : null}
                {submitting ? '连接服务并登录中…' : '登录'}
              </Button>
              <p className="text-muted-foreground text-center text-xs leading-relaxed">
                演示：admin@silky.local / admin123456（全权限）；viewer@silky.local 只读
              </p>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  );
}
