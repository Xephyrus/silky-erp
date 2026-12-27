'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  BankAccountDto,
  BankStatementDto,
  GlAccountDto,
  PageMeta,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import {
  bankAccountApi,
  bankStatementApi,
  glAccountApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { BankReconPanel } from './bank-recon-panel';

export function FinanceBankSection() {
  const t = useT();
  const [liveAccounts, setLiveAccounts] = useState<GlAccountDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [statements, setStatements] = useState<BankStatementDto[]>([]);
  const [statementPage, setStatementPage] = useState(1);
  const [statementMeta, setStatementMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveAccountPage, nextBankAccounts, pagedStatements] =
        await Promise.all([
          glAccountApi.list({ page: 1, pageSize: 100 }),
          bankAccountApi
            .list({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          bankStatementApi.list({ page: 1, pageSize: 20 }),
        ]);
      setLiveAccounts(liveAccountPage.items);
      setBankAccounts(nextBankAccounts);
      setStatements(pagedStatements.items);
      setStatementPage(1);
      setStatementMeta(pagedStatements.meta);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadStatementsPage(page: number) {
    setPageBusy(true);
    setError(null);
    try {
      const paged = await bankStatementApi.list({ page, pageSize: 20 });
      setStatements(paged.items);
      setStatementPage(page);
      setStatementMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(false);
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

      <BankReconPanel
        liveAccounts={liveAccounts}
        bankAccounts={bankAccounts}
        statements={statements}
        statementPage={statementPage}
        statementMeta={statementMeta}
        pageBusy={pageBusy}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadStatementsPage={(page) => void loadStatementsPage(page)}
      />
    </>
  );
}
