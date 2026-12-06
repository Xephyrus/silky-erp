'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@silky/ui';
import type { AuthUserDto } from '@silky/contracts';
import { ApiError, fetchMe } from '../../lib/api';
import { StatusBanner } from '../../components/status-banner';
import { TableSkeleton } from '../../components/page-loading';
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
      <div className="page-header">
        <div>
          <h1>组织权限</h1>
          <p className="lede">
            管理组织树、角色与用户赋角；角色变更后目标用户可点「刷新权限」（调用
            refresh）或重新登录。
          </p>
        </div>
      </div>
      <StatusBanner error={error} message={message} />

      <section className="panel">
        <h2>当前用户</h2>
        {!me ? (
          <TableSkeleton rows={5} className="min-h-40" />
        ) : (
          <Table className="table">
            <TableBody>
              <TableRow>
                <TableHead>邮箱</TableHead>
                <TableCell>{me.email}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>显示名</TableHead>
                <TableCell>{me.displayName}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>角色</TableHead>
                <TableCell className="mono">{me.roles.join(', ') || '—'}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>权限数</TableHead>
                <TableCell className="num">{me.permissions.length}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>租户 ID</TableHead>
                <TableCell className="mono">{me.tenantId}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
        <div className="form-actions mt-4">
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
