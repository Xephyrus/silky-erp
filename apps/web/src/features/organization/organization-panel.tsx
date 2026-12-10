'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@silky/ui';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@silky/ui';
import type { AuthUserDto } from '@silky/contracts';
import { ApiError, fetchMe } from '../../lib/api';
import { StatusBanner } from '../../components/status-banner';
import { TableSkeleton } from '../../components/page-loading';
import { useAuth } from '../auth/auth-provider';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { RbacPanel } from '../rbac/rbac-panel';
import { OrgTreePanel } from './org-tree-panel';

export function OrganizationPanel() {
  const { refreshSession } = useAuth();
  const t = useT();
  const [me, setMe] = useState<AuthUserDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMe = useCallback(async () => {
    setError(null);
    try {
      setMe(await fetchMe());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t('common.loadFailed'),
      );
    }
  }, [t]);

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
        setError(t('org.refreshFailedRelogin'));
        return;
      }
      await loadMe();
      setMessage(t('org.refreshSuccess'));
    } catch (err) {
      setError(formatPanelError(err, t) || t('org.refreshFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('org.pageTitle')}</h1>
          <p className="lede">{t('org.pageLede')}</p>
        </div>
      </div>
      <StatusBanner error={error} message={message} />

      <section className="panel">
        <h2>{t('org.currentUser')}</h2>
        {!me ? (
          <TableSkeleton rows={5} className="min-h-40" />
        ) : (
          <Table className="table">
            <TableBody>
              <TableRow>
                <TableHead>{t('common.email')}</TableHead>
                <TableCell>{me.email}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>{t('org.displayName')}</TableHead>
                <TableCell>{me.displayName}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>{t('org.roles')}</TableHead>
                <TableCell className="mono">{me.roles.join(', ') || '—'}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>{t('org.permissionCount')}</TableHead>
                <TableCell className="num">{me.permissions.length}</TableCell>
              </TableRow>
              <TableRow>
                <TableHead>{t('org.tenantId')}</TableHead>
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
            {busy ? t('common.refreshing') : t('org.refreshPermissions')}
          </Button>
        </div>
      </section>

      <OrgTreePanel />
      <RbacPanel />
    </div>
  );
}
