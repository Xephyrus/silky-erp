'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type { AccountingPeriodDto, FxExposureDto } from '@silky/contracts';
import { TableSkeleton, PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { accountingPeriodApi, glJournalApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

/** Finance money at 4dp — collapse IEEE float display noise. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

export function FinancePeriodsSection() {
  const t = useT();
  const [periods, setPeriods] = useState<AccountingPeriodDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const currentYear = new Date().getFullYear();
  const [periodYear, setPeriodYear] = useState(currentYear);
  const [periodYearDraft, setPeriodYearDraft] = useState(String(currentYear));
  const [monthEndYear, setMonthEndYear] = useState(new Date().getUTCFullYear());
  const [monthEndMonth, setMonthEndMonth] = useState(
    new Date().getUTCMonth() + 1,
  );
  const [yearEndYear, setYearEndYear] = useState(new Date().getUTCFullYear());
  const [fxRevalYear, setFxRevalYear] = useState(new Date().getUTCFullYear());
  const [fxRevalMonth, setFxRevalMonth] = useState(new Date().getUTCMonth() + 1);
  const [fxRateCurrency, setFxRateCurrency] = useState('USD');
  const [fxRateValue, setFxRateValue] = useState('7');
  const [fxRates, setFxRates] = useState<Array<{ currency: string; rate: number }>>(
    [],
  );
  const [fxExposure, setFxExposure] = useState<FxExposureDto | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const nextPeriods = await accountingPeriodApi.list({ year: periodYear });
      setPeriods(nextPeriods);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [periodYear, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onEnsurePeriods() {
    setBusyId('ensure-periods');
    setError(null);
    setMessage(null);
    try {
      const rows = await accountingPeriodApi.ensureYear({ year: periodYear });
      setPeriods(rows);
      setMessage(t('finance.periods.ensured', { year: periodYear }));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onClosePeriod(period: AccountingPeriodDto) {
    setBusyId(period.id);
    setError(null);
    setMessage(null);
    try {
      await accountingPeriodApi.close(period.id);
      setMessage(t('finance.periods.closed', { code: period.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReopenPeriod(period: AccountingPeriodDto) {
    setBusyId(period.id);
    setError(null);
    setMessage(null);
    try {
      await accountingPeriodApi.reopen(period.id);
      setMessage(t('finance.periods.reopened', { code: period.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onMonthEndClose() {
    setBusyId('month-end-close');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.monthEndClose({
        year: monthEndYear,
        month: monthEndMonth,
      });
      setMessage(
        t('finance.monthEnd.done', {
          period: `${monthEndYear}-${String(monthEndMonth).padStart(2, '0')}`,
          number: journal.number,
          entryDate: journal.entryDate,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onYearEndClose() {
    setBusyId('year-end-close');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.yearEndClose({ year: yearEndYear });
      setMessage(
        t('finance.yearEnd.done', {
          year: yearEndYear,
          number: journal.number,
          entryDate: journal.entryDate,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function monthEndIso(year: number, month: number): string {
    const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function onAddFxRate() {
    const currency = fxRateCurrency.trim().toUpperCase();
    const rate = Number(fxRateValue);
    if (!/^[A-Z]{3}$/.test(currency) || !(rate > 0)) {
      setError(t('finance.fxReval.rateInvalid'));
      return;
    }
    setFxRates((prev) => {
      const next = prev.filter((row) => row.currency !== currency);
      next.push({ currency, rate });
      next.sort((a, b) => a.currency.localeCompare(b.currency));
      return next;
    });
    setError(null);
  }

  async function onLoadFxExposure() {
    setBusyId('fx-exposure');
    setError(null);
    setMessage(null);
    try {
      const asOf = monthEndIso(fxRevalYear, fxRevalMonth);
      const report = await glJournalApi.fxExposure({
        asOf,
        rates: fxRates.length > 0 ? fxRates : undefined,
      });
      setFxExposure(report);
      setMessage(
        t('finance.fxReval.exposureLoaded', {
          asOf: report.asOf,
          base: report.baseCurrency,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onPostFxRevaluation() {
    setBusyId('fx-revaluation');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.fxRevaluation({
        year: fxRevalYear,
        month: fxRevalMonth,
        rates: fxRates,
      });
      setMessage(
        t('finance.fxReval.done', {
          period: `${fxRevalYear}-${String(fxRevalMonth).padStart(2, '0')}`,
          number: journal.number,
          entryDate: journal.entryDate,
        }),
      );
      await onLoadFxExposure();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('finance.loading')} />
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
        <h2>{t('finance.periods.title')}</h2>
        <p className="status-msg mt-0">{t('finance.periods.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onEnsurePeriods();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              type="number"
              value={periodYearDraft}
              onChange={(e) => setPeriodYearDraft(e.target.value)}
              onBlur={() => {
                const year = Number(periodYearDraft);
                if (Number.isInteger(year) && year >= 2000 && year <= 2100) {
                  setPeriodYear(year);
                } else {
                  setPeriodYearDraft(String(periodYear));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'ensure-periods'}>
              {t('finance.periods.ensureYear')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : periods.length === 0 ? (
          <p className="status-msg">{t('finance.periods.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('finance.periods.colRange')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((period) => (
                <TableRow key={period.id}>
                  <TableCell className="mono">{period.code}</TableCell>
                  <TableCell>
                    {period.startDate} → {period.endDate}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={period.status} />
                  </TableCell>
                  <TableCell>
                    {period.status === 'OPEN' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === period.id}
                        onClick={() => void onClosePeriod(period)}
                      >
                        {t('finance.periods.close')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === period.id}
                        onClick={() => void onReopenPeriod(period)}
                      >
                        {t('finance.periods.reopen')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('finance.monthEnd.title')}</h2>
        <p className="status-msg mt-0">{t('finance.monthEnd.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onMonthEndClose();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              type="number"
              value={monthEndYear}
              onChange={(e) => setMonthEndYear(Number(e.target.value))}
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              type="number"
              min={1}
              max={12}
              value={monthEndMonth}
              onChange={(e) => setMonthEndMonth(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'month-end-close'}>
              {t('finance.monthEnd.run')}
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>{t('finance.yearEnd.title')}</h2>
        <p className="status-msg mt-0">{t('finance.yearEnd.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onYearEndClose();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              type="number"
              value={yearEndYear}
              onChange={(e) => setYearEndYear(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'year-end-close'}>
              {t('finance.yearEnd.run')}
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>{t('finance.fxReval.title')}</h2>
        <p className="status-msg mt-0">{t('finance.fxReval.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadFxExposure();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              type="number"
              value={fxRevalYear}
              onChange={(e) => setFxRevalYear(Number(e.target.value))}
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              type="number"
              min={1}
              max={12}
              value={fxRevalMonth}
              onChange={(e) => setFxRevalMonth(Number(e.target.value))}
            />
          </label>
          <label>
            {t('finance.fx.currency')}
            <Input
              value={fxRateCurrency}
              onChange={(e) => setFxRateCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              type="number"
              min="0"
              step="any"
              value={fxRateValue}
              onChange={(e) => setFxRateValue(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onAddFxRate()}
            >
              {t('finance.fxReval.addRate')}
            </Button>
            <Button type="submit" disabled={busyId === 'fx-exposure'}>
              {t('finance.fxReval.preview')}
            </Button>
            <Button
              type="button"
              disabled={busyId === 'fx-revaluation' || fxRates.length === 0}
              onClick={() => void onPostFxRevaluation()}
            >
              {t('finance.fxReval.run')}
            </Button>
          </div>
        </form>
        {fxRates.length > 0 ? (
          <p className="status-msg m-0">
            {t('finance.fxReval.ratesList', {
              rates: fxRates
                .map((row) => `${row.currency}=${row.rate}`)
                .join(', '),
            })}
          </p>
        ) : null}
        {fxExposure ? (
          <div className="grid gap-3 mt-3">
            <p className="status-msg m-0">
              {t('finance.fxReval.summary', {
                asOf: fxExposure.asOf,
                base: fxExposure.baseCurrency,
                arDelta: fxExposure.ar.delta ?? '—',
                apDelta: fxExposure.ap.delta ?? '—',
                cashDelta: fxExposure.cash?.delta ?? '—',
              })}
            </p>
            {fxExposure.missingCurrencies.length > 0 ? (
              <p className="status-msg m-0">
                {t('finance.fxReval.missing', {
                  currencies: fxExposure.missingCurrencies.join(', '),
                })}
              </p>
            ) : null}
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('finance.fxReval.colSide')}</TableHead>
                  <TableHead>{t('finance.fx.currency')}</TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colOpenDoc')}
                  </TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colAtInvoice')}
                  </TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colAtClosing')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fxExposure.ar.lines.map((row) => (
                  <TableRow key={`ar-${row.currency}`}>
                    <TableCell>{t('finance.fxReval.side.ar')}</TableCell>
                    <TableCell className="mono">{row.currency}</TableCell>
                    <TableCell className="num">{formatMoney(row.openDocAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(row.atInvoiceRateBase)}</TableCell>
                    <TableCell className="num">
                      {row.atClosingRateBase == null
                        ? '—'
                        : formatMoney(row.atClosingRateBase)}
                    </TableCell>
                  </TableRow>
                ))}
                {fxExposure.ap.lines.map((row) => (
                  <TableRow key={`ap-${row.currency}`}>
                    <TableCell>{t('finance.fxReval.side.ap')}</TableCell>
                    <TableCell className="mono">{row.currency}</TableCell>
                    <TableCell className="num">{formatMoney(row.openDocAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(row.atInvoiceRateBase)}</TableCell>
                    <TableCell className="num">
                      {row.atClosingRateBase == null
                        ? '—'
                        : formatMoney(row.atClosingRateBase)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {(fxExposure.cash?.lines?.length ?? 0) > 0 ? (
              <>
                <h3 className="m-0 text-sm font-medium">
                  {t('finance.fxReval.cashTitle')}
                </h3>
                <Table className="table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('finance.fxReval.colSide')}</TableHead>
                      <TableHead>{t('finance.journals.account')}</TableHead>
                      <TableHead>{t('finance.fx.currency')}</TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colForeignBal')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colBaseBal')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colAtClosing')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colDelta')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fxExposure.cash.lines.map((row) => (
                      <TableRow key={`cash-${row.accountId}`}>
                        <TableCell>{t('finance.fxReval.side.cash')}</TableCell>
                        <TableCell className="mono">{row.accountCode}</TableCell>
                        <TableCell className="mono">{row.currency}</TableCell>
                        <TableCell className="num">{formatMoney(row.foreignBalance)}</TableCell>
                        <TableCell className="num">{formatMoney(row.baseBalance)}</TableCell>
                        <TableCell className="num">
                          {row.atClosingRateBase == null
                            ? '—'
                            : formatMoney(row.atClosingRateBase)}
                        </TableCell>
                        <TableCell className="num">
                          {row.delta == null ? '—' : formatMoney(row.delta)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            ) : null}
          </div>
        ) : (
          <p className="status-msg">{t('finance.fxReval.emptyHint')}</p>
        )}
      </div>
    </>
  );
}
