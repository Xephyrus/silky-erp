'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { GlAccountType, PayrollRunStatus } from '@silky/common';
import {
  Button,
  Field,
  FieldLabel,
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
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  BankAccountDto,
  EmployeeDto,
  GlAccountDto,
  PageMeta,
  PayrollGlMappingDto,
  PayrollRunDto,
} from '@silky/contracts';
import {
  bankAccountApi,
  employeeApi,
  glAccountApi,
  payrollGlMappingApi,
  payrollRunApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { currentYearMonth } from './hr-constants';

export function HrPayrollSection() {
  const t = useT();

  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunDto[]>([]);
  const [payrollPage, setPayrollPage] = useState(1);
  const [payrollMeta, setPayrollMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const nowYm = currentYearMonth();
  const [payYear, setPayYear] = useState(String(nowYm.year));
  const [payMonth, setPayMonth] = useState(String(nowYm.month));
  const [selectedPayrollId, setSelectedPayrollId] = useState<string | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [glAccounts, setGlAccounts] = useState<GlAccountDto[]>([]);
  const [payrollGlMapping, setPayrollGlMapping] = useState<PayrollGlMappingDto | null>(null);
  const [mapExpenseId, setMapExpenseId] = useState('');
  const [mapWagesId, setMapWagesId] = useState('');
  const [mapSocialId, setMapSocialId] = useState('');
  const [payoutAmountById, setPayoutAmountById] = useState<Record<string, string>>({});
  const [payoutBankById, setPayoutBankById] = useState<Record<string, string>>({});

  const employeeMap = useMemo(
    () => new Map(liveEmployees.map((row) => [row.id, row])),
    [liveEmployees],
  );
  const expenseAccounts = useMemo(
    () => glAccounts.filter((row) => row.isPostable && row.type === GlAccountType.EXPENSE),
    [glAccounts],
  );
  const liabilityAccounts = useMemo(
    () => glAccounts.filter((row) => row.isPostable && row.type === GlAccountType.LIABILITY),
    [glAccounts],
  );
  const selectedPayroll = useMemo(
    () => payrollRuns.find((row) => row.id === selectedPayrollId) ?? null,
    [payrollRuns, selectedPayrollId],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextLiveEmployees, pagedPayroll, nextBanks, nextGlAccounts, nextPayrollMapping] =
        await Promise.all([
          employeeApi.list({ page: 1, pageSize: 100 }),
          payrollRunApi.list({ page: 1, pageSize: 20 }),
          bankAccountApi
            .list({ page: 1, pageSize: 100 })
            .then((paged) => paged.items)
            .catch(() => [] as BankAccountDto[]),
          glAccountApi
            .list({ page: 1, pageSize: 100 })
            .then((paged) => paged.items)
            .catch(() => [] as GlAccountDto[]),
          payrollGlMappingApi.get().catch(() => null),
        ]);
      setLiveEmployees(nextLiveEmployees.items);
      setPayrollRuns(pagedPayroll.items);
      setPayrollPage(1);
      setPayrollMeta(pagedPayroll.meta);
      setBankAccounts(nextBanks.filter((row) => row.isActive));
      setGlAccounts(nextGlAccounts);
      setPayrollGlMapping(nextPayrollMapping);
      if (nextPayrollMapping) {
        setMapExpenseId(nextPayrollMapping.expenseAccountId);
        setMapWagesId(nextPayrollMapping.wagesPayableAccountId);
        setMapSocialId(nextPayrollMapping.socialPayableAccountId);
      }
      setSelectedPayrollId((value) => {
        if (value && pagedPayroll.items.some((row) => row.id === value)) return value;
        return pagedPayroll.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadPayrollPage(page: number) {
    setPageBusy('payroll');
    setError(null);
    try {
      const paged = await payrollRunApi.list({ page, pageSize: 20 });
      setPayrollRuns(paged.items);
      setPayrollPage(page);
      setPayrollMeta(paged.meta);
      setSelectedPayrollId(paged.items[0]?.id ?? null);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onSavePayrollGlMapping(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!mapExpenseId || !mapWagesId || !mapSocialId) {
      setError(t('hr.payrollMappingRequired'));
      return;
    }
    setBusyId('save-payroll-mapping');
    try {
      const saved = await payrollGlMappingApi.update({
        expenseAccountId: mapExpenseId,
        wagesPayableAccountId: mapWagesId,
        socialPayableAccountId: mapSocialId,
      });
      setPayrollGlMapping(saved);
      setMapExpenseId(saved.expenseAccountId);
      setMapWagesId(saved.wagesPayableAccountId);
      setMapSocialId(saved.socialPayableAccountId);
      setMessage(
        t('hr.payrollMappingSaved', {
          expense: saved.expenseAccountCode,
          wages: saved.wagesPayableAccountCode,
          social: saved.socialPayableAccountCode,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreatePayroll(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const year = Number(payYear);
    const month = Number(payMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      setError(t('hr.validYearMonthRequired'));
      return;
    }
    setBusyId('create-payroll');
    try {
      const created = await payrollRunApi.create({ year, month });
      setMessage(
        t('hr.payrollCreated', {
          number: created.number,
          year: created.year,
          month: String(created.month).padStart(2, '0'),
        }),
      );
      setSelectedPayrollId(created.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPayrollAction(
    row: PayrollRunDto,
    action: 'recalculate' | 'post' | 'payout' | 'cancel' | 'unpost',
  ) {
    setBusyId(`${action}-pay-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (
        action === 'cancel' &&
        !window.confirm(t('hr.confirmCancelPayroll', { number: row.number }))
      ) {
        return;
      }
      if (
        action === 'unpost' &&
        !window.confirm(t('hr.payroll.confirmUnpost', { number: row.number }))
      ) {
        return;
      }
      let payoutAmount: number | undefined;
      let payoutBankId: string | undefined;
      if (action === 'payout') {
        const open = Number(row.openAmount ?? 0);
        const rawAmount = (payoutAmountById[row.id] ?? '').trim();
        if (rawAmount) {
          payoutAmount = Number(rawAmount);
          if (!Number.isFinite(payoutAmount) || payoutAmount <= 0) {
            throw new Error(t('hr.payroll.payoutAmountPositive'));
          }
        } else {
          payoutAmount = open > 0 ? open : undefined;
        }
        const amountLabel = payoutAmount != null ? String(payoutAmount) : String(open);
        if (
          !window.confirm(
            t('hr.confirmPayoutPartial', {
              number: row.number,
              amount: amountLabel,
              open: String(open),
            }),
          )
        ) {
          return;
        }
        payoutBankId = payoutBankById[row.id]?.trim() || undefined;
      }
      const updated =
        action === 'payout'
          ? await payrollRunApi.payout(row.id, {
              amount: payoutAmount,
              bankAccountId: payoutBankId,
            })
          : await payrollRunApi[action](row.id);
      setMessage(
        t('hr.statusChanged', {
          number: updated.number,
          status: updated.status,
        }),
      );
      setSelectedPayrollId(updated.id);
      if (action === 'payout') {
        setPayoutAmountById((prev) => {
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function reverseLastPayout(row: PayrollRunDto) {
    const active = [...(row.payouts ?? [])].filter((p) => !p.reversed).sort((a, b) => b.seq - a.seq);
    const last = active[0];
    if (!last) {
      setError(t('hr.payroll.noActivePayoutToReverse'));
      return;
    }
    if (
      !window.confirm(
        t('hr.payroll.confirmReversePayout', {
          number: row.number,
          seq: String(last.seq),
          amount: String(last.amount),
        }),
      )
    ) {
      return;
    }
    setBusyId(`reverse-payout-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await payrollRunApi.reversePayout(row.id, last.seq);
      setMessage(
        t('hr.statusChanged', {
          number: updated.number,
          status: updated.status,
        }),
      );
      setSelectedPayrollId(updated.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div>
        <StatusBanner error={error} message={message} loading={t('hr.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>
      <StatusBanner message={message} error={error} loading={loading ? t('hr.loading') : null} />
      <div className="panel">
        <h2>{t('hr.payrollTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.payrollLede')}</p>
        <h3 className="mt-0">{t('hr.payrollMappingTitle')}</h3>
        <p className="status-msg mt-0">{t('hr.payrollMappingLede')}</p>
        <form className="form-grid mb-4" onSubmit={onSavePayrollGlMapping}>
          <label>
            {t('hr.payrollMappingExpense')}
            <NativeSelect
              className="w-full"
              value={mapExpenseId}
              onChange={(e) => setMapExpenseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {expenseAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.payrollMappingWages')}
            <NativeSelect
              className="w-full"
              value={mapWagesId}
              onChange={(e) => setMapWagesId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {liabilityAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.payrollMappingSocial')}
            <NativeSelect
              className="w-full"
              value={mapSocialId}
              onChange={(e) => setMapSocialId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {liabilityAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary" disabled={busyId === 'save-payroll-mapping'}>
              {t('hr.savePayrollMapping')}
            </Button>
          </div>
        </form>
        {payrollGlMapping ? (
          <p className="status-msg mb-4">
            {t('hr.payrollMappingCurrent', {
              expense: payrollGlMapping.expenseAccountCode,
              wages: payrollGlMapping.wagesPayableAccountCode,
              social: payrollGlMapping.socialPayableAccountCode,
            })}
          </p>
        ) : null}
        <form className="form-grid mb-4" onSubmit={onCreatePayroll}>
          <label>
            {t('common.year')}
            <Input
              className="field num"
              type="number"
              min="2000"
              step="1"
              value={payYear}
              onChange={(e) => setPayYear(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              className="field num"
              type="number"
              min="1"
              max="12"
              step="1"
              value={payMonth}
              onChange={(e) => setPayMonth(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-payroll'}>
              {t('hr.createPayroll')}
            </Button>
          </div>
        </form>

        {loading && !payrollRuns.length ? (
          <TableSkeleton />
        ) : payrollRuns.length === 0 ? (
          <p className="status-msg">{t('hr.emptyPayroll')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('hr.yearMonth')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.lineGross')}</TableHead>
                <TableHead className="num">{t('hr.lineNet')}</TableHead>
                <TableHead className="num">{t('hr.employerContribution')}</TableHead>
                <TableHead className="num">{t('hr.paidAmount')}</TableHead>
                <TableHead className="num">{t('hr.openAmount')}</TableHead>
                <TableHead>{t('hr.postedPaid')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payrollRuns.map((row) => {
                const canPayout =
                  row.status === PayrollRunStatus.POSTED ||
                  row.status === PayrollRunStatus.PARTIALLY_PAID;
                const activePayouts = (row.payouts ?? []).filter((p) => !p.reversed);
                const canReversePayout = activePayouts.length > 0;
                const canUnpost =
                  row.status === PayrollRunStatus.POSTED && Number(row.paidAmount ?? 0) <= 1e-9;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell className="mono">
                      {row.year}-{String(row.month).padStart(2, '0')}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">{row.grossPay ?? 0}</TableCell>
                    <TableCell className="num">{row.netPay ?? 0}</TableCell>
                    <TableCell className="num">{row.employerContribution ?? 0}</TableCell>
                    <TableCell className="num">{row.paidAmount ?? 0}</TableCell>
                    <TableCell className="num">{row.openAmount ?? 0}</TableCell>
                    <TableCell className="mono">
                      {row.paidAt
                        ? t('hr.paidAt', { at: row.paidAt })
                        : row.postedAt
                          ? t('hr.postedAt', { at: row.postedAt })
                          : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions flex-col items-stretch gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setSelectedPayrollId(row.id)}
                        >
                          {t('common.details')}
                        </Button>
                        {row.status === PayrollRunStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `recalculate-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'recalculate')}
                            >
                              {t('hr.recalculate')}
                            </Button>
                            <Button
                              type="button"
                              disabled={busyId === `post-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'post')}
                            >
                              {t('hr.post')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          </>
                        ) : null}
                        {canPayout ? (
                          <div className="flex flex-wrap items-end gap-2">
                            <Field className="min-w-28">
                              <FieldLabel>{t('hr.payoutAmount')}</FieldLabel>
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                className="field w-28"
                                placeholder={String(row.openAmount ?? 0)}
                                value={payoutAmountById[row.id] ?? ''}
                                onChange={(e) =>
                                  setPayoutAmountById((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                              />
                            </Field>
                            <Field className="min-w-40">
                              <FieldLabel>{t('hr.payoutBank')}</FieldLabel>
                              <NativeSelect
                                value={payoutBankById[row.id] ?? ''}
                                onChange={(e) =>
                                  setPayoutBankById((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                              >
                                <NativeSelectOption value="">
                                  {t('hr.payoutBankDefault')}
                                </NativeSelectOption>
                                {bankAccounts.map((bank) => (
                                  <NativeSelectOption key={bank.id} value={bank.id}>
                                    {bank.code} · {bank.name}
                                  </NativeSelectOption>
                                ))}
                              </NativeSelect>
                            </Field>
                            <Button
                              type="button"
                              disabled={busyId === `payout-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'payout')}
                            >
                              {t('hr.payout')}
                            </Button>
                          </div>
                        ) : null}
                        {canReversePayout ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `reverse-payout-${row.id}`}
                            onClick={() => void reverseLastPayout(row)}
                          >
                            {t('hr.payroll.reverseLastPayout')}
                          </Button>
                        ) : null}
                        {canUnpost ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `unpost-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'unpost')}
                          >
                            {t('hr.payroll.unpost')}
                          </Button>
                        ) : null}
                        {(row.payouts ?? []).length > 0 ? (
                          <div className="text-xs text-muted-foreground space-y-1">
                            <div>{t('hr.payroll.payoutsTitle')}</div>
                            {(row.payouts ?? []).map((p) => (
                              <div key={`${row.id}-payout-${p.seq}`} className="mono">
                                {t('hr.payroll.payoutSeq', { seq: String(p.seq) })} · {p.amount}
                                {p.reversed ? ` · ${t('hr.payroll.payoutReversed')}` : ''}
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={payrollPage}
          totalPages={payrollMeta?.totalPages ?? 1}
          total={payrollMeta?.total ?? payrollRuns.length}
          busy={pageBusy === 'payroll'}
          onChange={(page) => void loadPayrollPage(page)}
        />

        {selectedPayroll ? (
          <div className="mt-4">
            <h3 className="mt-0">
              {t('hr.payrollLinesTitle', {
                number: selectedPayroll.number,
                year: selectedPayroll.year,
                month: String(selectedPayroll.month).padStart(2, '0'),
              })}
            </h3>
            {selectedPayroll.lines.length === 0 ? (
              <p className="status-msg">{t('hr.emptyPayrollLines')}</p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common.employee')}</TableHead>
                    <TableHead className="num">{t('hr.lineBase')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtHours')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtPay')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDays')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDeduction')}</TableHead>
                    <TableHead className="num">{t('hr.lineShiftAnomalyMinutes')}</TableHead>
                    <TableHead className="num">{t('hr.lineShiftAnomalyDeduction')}</TableHead>
                    <TableHead className="num">{t('hr.lineProdHours')}</TableHead>
                    <TableHead className="num">{t('hr.lineProdPay')}</TableHead>
                    <TableHead className="num">{t('hr.linePieceQty')}</TableHead>
                    <TableHead className="num">{t('hr.linePiecePay')}</TableHead>
                    <TableHead className="num">{t('hr.lineCommissionPay')}</TableHead>
                    <TableHead className="num">{t('hr.lineGross')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployeeSi')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployeeHf')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployerSi')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployerHf')}</TableHead>
                    <TableHead className="num">{t('hr.lineNet')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedPayroll.lines.map((line) => {
                    const emp = employeeMap.get(line.employeeId);
                    return (
                      <TableRow key={line.id}>
                        <TableCell>
                          {emp ? `${emp.code} · ${emp.name}` : line.employeeId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="num">{line.baseSalary}</TableCell>
                        <TableCell className="num">{line.overtimeHours}</TableCell>
                        <TableCell className="num">{line.overtimePay}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDays}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDeduction}</TableCell>
                        <TableCell className="num">{line.shiftAnomalyMinutes ?? 0}</TableCell>
                        <TableCell className="num">{line.shiftAnomalyDeduction ?? 0}</TableCell>
                        <TableCell className="num">{line.productionHours ?? 0}</TableCell>
                        <TableCell className="num">{line.productionPay ?? 0}</TableCell>
                        <TableCell className="num">{line.pieceQuantity ?? 0}</TableCell>
                        <TableCell className="num">{line.piecePay ?? 0}</TableCell>
                        <TableCell className="num">{line.commissionPay ?? 0}</TableCell>
                        <TableCell className="num">{line.grossPay}</TableCell>
                        <TableCell className="num">{line.employeeSi ?? 0}</TableCell>
                        <TableCell className="num">{line.employeeHf ?? 0}</TableCell>
                        <TableCell className="num">{line.employerSi ?? 0}</TableCell>
                        <TableCell className="num">{line.employerHf ?? 0}</TableCell>
                        <TableCell className="num">{line.netPay ?? 0}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
