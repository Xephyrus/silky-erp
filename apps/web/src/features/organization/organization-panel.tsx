'use client';

import {
  Button,
  Checkbox,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@silky/ui';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import type { AuthUserDto, TenantDto } from '@silky/contracts';
import { ApiError, fetchMe, organizationApi } from '../../lib/api';
import { PageHeaderHeading } from '../../components/console-icons';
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
  const [tenant, setTenant] = useState<TenantDto | null>(null);
  const [baseCurrencyDraft, setBaseCurrencyDraft] = useState('CNY');
  const [qtyTolDraft, setQtyTolDraft] = useState('0');
  const [priceTolDraft, setPriceTolDraft] = useState('2');
  const [cnDnSameSourceDraft, setCnDnSameSourceDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [currencyBusy, setCurrencyBusy] = useState(false);

  const loadMe = useCallback(async () => {
    setError(null);
    try {
      setMe(await fetchMe());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.loadFailed'));
    }
  }, [t]);

  const loadTenant = useCallback(async () => {
    try {
      const current = await organizationApi.currentTenant();
      setTenant(current);
      setBaseCurrencyDraft(current?.baseCurrency ?? 'CNY');
      setQtyTolDraft(String(current?.apMatchQtyTolerancePct ?? 0));
      setPriceTolDraft(String(current?.apMatchPriceTolerancePct ?? 2));
      setCnDnSameSourceDraft(Boolean(current?.cnDnRequireSameSource));
    } catch (err) {
      setError(formatPanelError(err, t) || t('common.loadFailed'));
    }
  }, [t]);

  useEffect(() => {
    void loadMe();
    void loadTenant();
  }, [loadMe, loadTenant]);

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

  async function onSaveBaseCurrency(event: SubmitEvent) {
    event.preventDefault();
    setCurrencyBusy(true);
    setError(null);
    setMessage(null);
    try {
      const qtyTol = Number(qtyTolDraft);
      const priceTol = Number(priceTolDraft);
      const updated = await organizationApi.updateCurrentTenant({
        baseCurrency: baseCurrencyDraft.trim().toUpperCase(),
        apMatchQtyTolerancePct: Number.isFinite(qtyTol) ? qtyTol : 0,
        apMatchPriceTolerancePct: Number.isFinite(priceTol) ? priceTol : 2,
        cnDnRequireSameSource: cnDnSameSourceDraft,
      });
      setTenant(updated);
      setBaseCurrencyDraft(updated.baseCurrency);
      setQtyTolDraft(String(updated.apMatchQtyTolerancePct));
      setPriceTolDraft(String(updated.apMatchPriceTolerancePct));
      setCnDnSameSourceDraft(Boolean(updated.cnDnRequireSameSource));
      setMessage(t('org.baseCurrency.saved', { currency: updated.baseCurrency }));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setCurrencyBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/organization">{t('org.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('org.pageLede')}</p>
        </div>
      </div>
      <StatusBanner error={error} message={message} />

      <section className="panel">
        <h2>{t('org.baseCurrency.title')}</h2>
        <p className="status-msg mt-0">{t('org.baseCurrency.lede')}</p>
        <form className="form-grid mb-2" onSubmit={(e) => void onSaveBaseCurrency(e)}>
          <label>
            {t('org.baseCurrency.label')}
            <Input
              value={baseCurrencyDraft}
              onChange={(e) => setBaseCurrencyDraft(e.target.value.toUpperCase())}
              maxLength={3}
              required
            />
          </label>
          <label>
            {t('org.apMatch.qtyTolerance')}
            <Input
              type="number"
              min="0"
              step="any"
              value={qtyTolDraft}
              onChange={(e) => setQtyTolDraft(e.target.value)}
            />
          </label>
          <label>
            {t('org.apMatch.priceTolerance')}
            <Input
              type="number"
              min="0"
              step="any"
              value={priceTolDraft}
              onChange={(e) => setPriceTolDraft(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 self-end pb-2">
            <Checkbox
              id="org-cn-dn-same-source"
              checked={cnDnSameSourceDraft}
              onCheckedChange={(v) => setCnDnSameSourceDraft(v === true)}
            />
            <span>{t('org.cnDnRequireSameSource')}</span>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={currencyBusy || !tenant}>
              {t('org.baseCurrency.save')}
            </Button>
          </div>
        </form>
        <p className="status-msg mt-0">{t('org.apMatch.hint')}</p>
        <p className="status-msg mt-0">{t('org.cnDnRequireSameSource.hint')}</p>
        {tenant ? (
          <p className="status-msg m-0">
            {t('org.baseCurrency.current', {
              name: tenant.name,
              currency: tenant.baseCurrency,
            })}
          </p>
        ) : null}
      </section>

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
