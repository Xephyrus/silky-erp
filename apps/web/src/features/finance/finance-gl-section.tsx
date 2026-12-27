'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  PageMeta,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { glAccountApi, glJournalApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { GlBalancesPanel } from './gl-balances-panel';
import { GlJournalsPanel } from './gl-journals-panel';

export function FinanceGlSection() {
  const t = useT();
  const [liveAccounts, setLiveAccounts] = useState<GlAccountDto[]>([]);
  const [journals, setJournals] = useState<GlJournalDto[]>([]);
  const [journalPage, setJournalPage] = useState(1);
  const [journalMeta, setJournalMeta] = useState<PageMeta | null>(null);
  const [balances, setBalances] = useState<GlAccountBalanceDto[]>([]);
  const [balancePage, setBalancePage] = useState(1);
  const [balanceMeta, setBalanceMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<'journals' | 'balances' | null>(
    null,
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveAccountPage, nextJournals, pagedBalances] = await Promise.all([
        glAccountApi.list({ page: 1, pageSize: 100 }),
        glJournalApi.list({ page: 1, pageSize: 30 }),
        glAccountApi.balances({ page: 1, pageSize: 20 }),
      ]);
      setLiveAccounts(liveAccountPage.items);
      setJournals(nextJournals.items);
      setJournalPage(1);
      setJournalMeta(nextJournals.meta);
      setBalances(pagedBalances.items);
      setBalancePage(1);
      setBalanceMeta(pagedBalances.meta);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadJournalsPage(page: number) {
    setPageBusy('journals');
    setError(null);
    try {
      const paged = await glJournalApi.list({ page, pageSize: 30 });
      setJournals(paged.items);
      setJournalPage(page);
      setJournalMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadBalancesPage(page: number) {
    setPageBusy('balances');
    setError(null);
    try {
      const paged = await glAccountApi.balances({ page, pageSize: 20 });
      setBalances(paged.items);
      setBalancePage(page);
      setBalanceMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner
          error={error}
          message={message}
          loading={t('finance.loading')}
        />
        <PageContentLoading />
      </>
    );
  }

  return (
    <>
      <StatusBanner
        error={error}
        message={message}
        loading={loading ? t('common.refreshing') : null}
      />

      <GlJournalsPanel
        liveAccounts={liveAccounts}
        journals={journals}
        journalPage={journalPage}
        journalMeta={journalMeta}
        pageBusy={pageBusy === 'journals'}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadJournalsPage={(page) => void loadJournalsPage(page)}
      />

      <GlBalancesPanel
        liveAccounts={liveAccounts}
        balances={balances}
        balancePage={balancePage}
        balanceMeta={balanceMeta}
        pageBusy={pageBusy === 'balances'}
        onLoadBalancesPage={(page) => void loadBalancesPage(page)}
      />
    </>
  );
}
