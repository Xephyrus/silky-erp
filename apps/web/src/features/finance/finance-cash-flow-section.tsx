'use client';

import {
  useCallback,
  useEffect,
  useState,
  type SubmitEvent,
} from 'react';
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import type {
  CashFlowAccountMappingDto,
  CashFlowSection,
  CashFlowStatementDto,
  CashFlowWcRole,
  GlAccountDto,
  PageMeta,
} from '@silky/contracts';
import {
  cashFlowMappingApi,
  glAccountApi,
  glJournalApi,
} from '../../lib/api';
import { Pager } from '../../components/pager';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Finance money at 4dp — collapse IEEE float display noise. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

export function FinanceCashFlowSection() {
  const t = useT();
  const [liveAccounts, setLiveAccounts] = useState<GlAccountDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [cashFlowFrom, setCashFlowFrom] = useState(
    () => `${new Date().getFullYear()}-01-01`,
  );
  const [cashFlowTo, setCashFlowTo] = useState(todayIsoDate());
  const [cashFlowMethod, setCashFlowMethod] = useState<'direct' | 'indirect'>(
    'direct',
  );
  const [cashFlow, setCashFlow] = useState<CashFlowStatementDto | null>(null);
  const [cashFlowMappings, setCashFlowMappings] = useState<
    CashFlowAccountMappingDto[]
  >([]);
  const [liveCashFlowMappings, setLiveCashFlowMappings] = useState<
    CashFlowAccountMappingDto[]
  >([]);
  const [cashFlowMappingPage, setCashFlowMappingPage] = useState(1);
  const [cashFlowMappingMeta, setCashFlowMappingMeta] =
    useState<PageMeta | null>(null);
  const [cfmAccountId, setCfmAccountId] = useState('');
  const [cfmSection, setCfmSection] = useState<CashFlowSection>('operating');
  const [cfmWcRole, setCfmWcRole] = useState<CashFlowWcRole>('none');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveAccountPage, pagedCashFlowMappings, liveCashFlowMappingPage] =
        await Promise.all([
          glAccountApi.list({ page: 1, pageSize: 100 }),
          cashFlowMappingApi.list({ page: 1, pageSize: 20 }),
          cashFlowMappingApi.list({ page: 1, pageSize: 100 }),
        ]);
      setLiveAccounts(liveAccountPage.items);
      setCashFlowMappings(pagedCashFlowMappings.items);
      setCashFlowMappingPage(1);
      setCashFlowMappingMeta(pagedCashFlowMappings.meta);
      setLiveCashFlowMappings(liveCashFlowMappingPage.items);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadCashFlowMappingsPage(page: number) {
    setPageBusy('cash-flow-mappings');
    setError(null);
    try {
      const paged = await cashFlowMappingApi.list({ page, pageSize: 20 });
      setCashFlowMappings(paged.items);
      setCashFlowMappingPage(page);
      setCashFlowMappingMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onLoadCashFlow() {
    setBusyId('cash-flow');
    setError(null);
    setMessage(null);
    try {
      const report = await glJournalApi.cashFlow({
        from: cashFlowFrom,
        to: cashFlowTo,
        method: cashFlowMethod,
      });
      setCashFlow(report);
      setMessage(
        t('finance.cashFlow.loaded', {
          from: report.from,
          to: report.to,
          net: report.netChange,
          method:
            report.method === 'indirect'
              ? t('finance.cashFlow.method.indirect')
              : t('finance.cashFlow.method.direct'),
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateCashFlowMapping(event: SubmitEvent) {
    event.preventDefault();
    if (!cfmAccountId) {
      setError(t('finance.cashFlow.mapping.selectAccount'));
      return;
    }
    setBusyId('cfm-create');
    setError(null);
    setMessage(null);
    try {
      const created = await cashFlowMappingApi.create({
        accountId: cfmAccountId,
        section: cfmSection,
        wcRole: cfmWcRole,
      });
      setMessage(
        t('finance.cashFlow.mapping.created', {
          code: created.accountCode,
          section: created.section,
        }),
      );
      setCfmAccountId('');
      setCfmSection('operating');
      setCfmWcRole('none');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateCashFlowMapping(
    row: CashFlowAccountMappingDto,
    patch: { section?: CashFlowSection; wcRole?: CashFlowWcRole },
  ) {
    setBusyId(`cfm-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await cashFlowMappingApi.update(row.id, patch);
      setMessage(
        t('finance.cashFlow.mapping.updated', { code: updated.accountCode }),
      );
      setCashFlowMappings((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m)),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteCashFlowMapping(row: CashFlowAccountMappingDto) {
    setBusyId(`cfm-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await cashFlowMappingApi.delete(row.id);
      setMessage(
        t('finance.cashFlow.mapping.deleted', { code: row.accountCode }),
      );
      setCashFlowMappings((prev) => prev.filter((m) => m.id !== row.id));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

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
      <div className="panel">
        <h2>{t('finance.cashFlow.title')}</h2>
        <p className="status-msg mt-0">{t('finance.cashFlow.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadCashFlow();
          }}
        >
          <label>
            {t('common.from')}
            <Input
              type="date"
              value={cashFlowFrom}
              onChange={(e) => setCashFlowFrom(e.target.value)}
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              type="date"
              value={cashFlowTo}
              onChange={(e) => setCashFlowTo(e.target.value)}
            />
          </label>
          <label>
            {t('finance.cashFlow.method')}
            <NativeSelect
              value={cashFlowMethod}
              onChange={(e) =>
                setCashFlowMethod(
                  e.target.value === 'indirect' ? 'indirect' : 'direct',
                )
              }
            >
              <NativeSelectOption value="direct">
                {t('finance.cashFlow.method.direct')}
              </NativeSelectOption>
              <NativeSelectOption value="indirect">
                {t('finance.cashFlow.method.indirect')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'cash-flow'}>
              {t('finance.cashFlow.query')}
            </Button>
          </div>
        </form>
        {cashFlow ? (
          <div className="grid gap-3">
            <p className="status-msg m-0">
              {t('finance.cashFlow.summary', {
                opening: cashFlow.openingCash,
                closing: cashFlow.closingCash,
                net: cashFlow.netChange,
                method:
                  cashFlow.method === 'indirect'
                    ? t('finance.cashFlow.method.indirect')
                    : t('finance.cashFlow.method.direct'),
              })}
            </p>
            {cashFlow.method === 'indirect' &&
            (cashFlow.operatingAdjustments?.length ?? 0) > 0 ? (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('finance.cashFlow.colAdjustment')}</TableHead>
                    <TableHead className="num">
                      {t('finance.cashFlow.colNet')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cashFlow.operatingAdjustments!.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>
                        {row.key === 'netIncome'
                          ? t('finance.cashFlow.adj.netIncome')
                          : t('finance.cashFlow.adj.delta', {
                              code: row.accountCode ?? row.key,
                            })}
                      </TableCell>
                      <TableCell className="num">{formatMoney(row.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('finance.cashFlow.colSection')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colInflow')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colOutflow')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colNet')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cashFlow.sections.map((row) => (
                  <TableRow key={row.section}>
                    <TableCell>
                      {row.section === 'operating'
                        ? t('finance.cashFlow.section.operating')
                        : row.section === 'investing'
                          ? t('finance.cashFlow.section.investing')
                          : t('finance.cashFlow.section.financing')}
                    </TableCell>
                    <TableCell className="num">{formatMoney(row.inflow)}</TableCell>
                    <TableCell className="num">{formatMoney(row.outflow)}</TableCell>
                    <TableCell className="num">{formatMoney(row.net)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="status-msg">{t('finance.cashFlow.emptyHint')}</p>
        )}

        <h3 className="mt-6">{t('finance.cashFlow.mapping.title')}</h3>
        <p className="status-msg mt-0">{t('finance.cashFlow.mapping.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateCashFlowMapping}>
          <label>
            {t('finance.cashFlow.mapping.account')}
            <NativeSelect
              value={cfmAccountId}
              onChange={(e) => setCfmAccountId(e.target.value)}
            >
              <NativeSelectOption value="">
                {t('finance.cashFlow.mapping.selectAccount')}
              </NativeSelectOption>
              {liveAccounts
                .filter(
                  (a) =>
                    a.code !== '1001' &&
                    !liveCashFlowMappings.some((m) => m.accountId === a.id),
                )
                .map((a) => (
                  <NativeSelectOption key={a.id} value={a.id}>
                    {a.code} {a.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.cashFlow.mapping.section')}
            <NativeSelect
              value={cfmSection}
              onChange={(e) =>
                setCfmSection(e.target.value as CashFlowSection)
              }
            >
              <NativeSelectOption value="operating">
                {t('finance.cashFlow.section.operating')}
              </NativeSelectOption>
              <NativeSelectOption value="investing">
                {t('finance.cashFlow.section.investing')}
              </NativeSelectOption>
              <NativeSelectOption value="financing">
                {t('finance.cashFlow.section.financing')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <label>
            {t('finance.cashFlow.mapping.wcRole')}
            <NativeSelect
              value={cfmWcRole}
              onChange={(e) =>
                setCfmWcRole(e.target.value as CashFlowWcRole)
              }
            >
              <NativeSelectOption value="none">
                {t('finance.cashFlow.mapping.wcRole.none')}
              </NativeSelectOption>
              <NativeSelectOption value="asset">
                {t('finance.cashFlow.mapping.wcRole.asset')}
              </NativeSelectOption>
              <NativeSelectOption value="liability">
                {t('finance.cashFlow.mapping.wcRole.liability')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'cfm-create'}>
              {t('finance.cashFlow.mapping.create')}
            </Button>
          </div>
        </form>
        {cashFlowMappings.length === 0 ? (
          <p className="status-msg">{t('finance.cashFlow.mapping.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('finance.cashFlow.mapping.account')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.section')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.wcRole')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.system')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cashFlowMappings.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.accountCode} {row.accountName}
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      value={row.section}
                      disabled={busyId === `cfm-${row.id}`}
                      onChange={(e) =>
                        void onUpdateCashFlowMapping(row, {
                          section: e.target.value as CashFlowSection,
                        })
                      }
                    >
                      <NativeSelectOption value="operating">
                        {t('finance.cashFlow.section.operating')}
                      </NativeSelectOption>
                      <NativeSelectOption value="investing">
                        {t('finance.cashFlow.section.investing')}
                      </NativeSelectOption>
                      <NativeSelectOption value="financing">
                        {t('finance.cashFlow.section.financing')}
                      </NativeSelectOption>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      value={row.wcRole}
                      disabled={busyId === `cfm-${row.id}`}
                      onChange={(e) =>
                        void onUpdateCashFlowMapping(row, {
                          wcRole: e.target.value as CashFlowWcRole,
                        })
                      }
                    >
                      <NativeSelectOption value="none">
                        {t('finance.cashFlow.mapping.wcRole.none')}
                      </NativeSelectOption>
                      <NativeSelectOption value="asset">
                        {t('finance.cashFlow.mapping.wcRole.asset')}
                      </NativeSelectOption>
                      <NativeSelectOption value="liability">
                        {t('finance.cashFlow.mapping.wcRole.liability')}
                      </NativeSelectOption>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    {row.isSystem ? t('common.yes') : t('common.no')}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={
                        row.isSystem || busyId === `cfm-del-${row.id}`
                      }
                      onClick={() => void onDeleteCashFlowMapping(row)}
                    >
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={cashFlowMappingPage}
          totalPages={cashFlowMappingMeta?.totalPages ?? 1}
          total={cashFlowMappingMeta?.total ?? cashFlowMappings.length}
          busy={pageBusy === 'cash-flow-mappings'}
          onChange={(page) => void loadCashFlowMappingsPage(page)}
        />
      </div>
    </>
  );
}
