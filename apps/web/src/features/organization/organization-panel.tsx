'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@silky/ui';
import type { AuthUserDto } from '@silky/contracts';
import { ApiError, fetchMe } from '../../lib/api';
import { useAuth } from '../auth/auth-provider';
import { RbacPanel } from '../rbac/rbac-panel';
import { OrgTreePanel } from './org-tree-panel';

export function OrganizationPanel() {
  const { refreshSession } = useAuth();
  const [me, setMe] = useState<AuthUserDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMe = useCallback(async () => {
    setError(null);
    try {
      setMe(await fetchMe());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载失败');
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function onRefreshPermissions() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const ok = await refreshSession();
      if (!ok) {
        setError('刷新失败，请重新登录');
        return;
      }
      await loadMe();
      setMessage('已用 refresh 重新签发 access，权限已更新');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '刷新失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <h1>组织权限</h1>
      <p>
        管理组织树、角色与用户赋角；角色变更后目标用户可点「刷新权限」（调用 refresh）或重新登录。
      </p>
      {error ? <p className="status-msg error">{error}</p> : null}
      {message ? <p className="status-msg">{message}</p> : null}

      <section className="panel" style={{ marginBottom: '1.5rem' }}>
        <h2>当前用户</h2>
        {!me ? (
          <p className="status-msg">加载中…</p>
        ) : (
          <table className="table">
            <tbody>
              <tr>
                <th>邮箱</th>
                <td>{me.email}</td>
              </tr>
              <tr>
                <th>显示名</th>
                <td>{me.displayName}</td>
              </tr>
              <tr>
                <th>角色</th>
                <td className="mono">{me.roles.join(', ') || '—'}</td>
              </tr>
              <tr>
                <th>权限数</th>
                <td className="num">{me.permissions.length}</td>
              </tr>
              <tr>
                <th>租户 ID</th>
                <td className="mono">{me.tenantId}</td>
              </tr>
            </tbody>
          </table>
        )}
        <div className="form-actions" style={{ marginTop: '1rem' }}>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void onRefreshPermissions()}
          >
            {busy ? '刷新中…' : '刷新权限'}
          </Button>
        </div>
      </section>

      <OrgTreePanel />
      <RbacPanel />
    </div>
  );
}
