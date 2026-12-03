'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@silky/ui';
import { ApiError } from '../../lib/api';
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

  async function onSubmit(event: FormEvent) {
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

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '1.5rem',
      }}
    >
      <form className="panel" style={{ width: 'min(420px, 100%)', display: 'grid', gap: '1rem' }} onSubmit={onSubmit}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>Silky ERP</h1>
          <p style={{ margin: '0.4rem 0 0', color: 'var(--silky-color-muted)' }}>
            登录运营工作台
          </p>
        </div>
        <label style={{ display: 'grid', gap: '0.35rem' }}>
          <span>租户 slug</span>
          <input
            className="field"
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
            autoComplete="organization"
          />
        </label>
        <label style={{ display: 'grid', gap: '0.35rem' }}>
          <span>邮箱</span>
          <input
            className="field"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
        </label>
        <label style={{ display: 'grid', gap: '0.35rem' }}>
          <span>密码</span>
          <input
            className="field"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error ? (
          <p style={{ margin: 0, color: 'var(--silky-color-danger, #b42318)' }}>{error}</p>
        ) : null}
        <Button type="submit" disabled={submitting}>
          {submitting ? '登录中…' : '登录'}
        </Button>
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--silky-color-muted)' }}>
          演示：admin@silky.local / admin123456（全权限）；viewer@silky.local 只读
        </p>
      </form>
    </div>
  );
}
