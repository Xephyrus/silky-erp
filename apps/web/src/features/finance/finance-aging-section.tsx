'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
import type {
  BankAccountDto,
  CustomerDto,
  FinanceAgingBucket,
  FinanceAgingLineDto,
  FinanceAgingSummaryDto,
  VendorDto,
} from '@silky/contracts';
import { CardsSkeleton, TableSkeleton, PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { Pager } from '../../components/pager';
import {
  bankAccountApi,
  financeAgingApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

/** Finance money at 4dp — collapse IEEE float display noise. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

const BUCKET_KEYS: Record<
  FinanceAgingBucket,
  | 'finance.aging.bucket.0_30'
  | 'finance.aging.bucket.31_60'
  | 'finance.aging.bucket.61_90'
  | 'finance.aging.bucket.90_plus'
> = {
  '0_30': 'finance.aging.bucket.0_30',
  '31_60': 'finance.aging.bucket.31_60',
  '61_90': 'finance.aging.bucket.61_90',
  '90_plus': 'finance.aging.bucket.90_plus',
};

const DOC_TYPE_KEYS: Record<
  FinanceAgingLineDto['docType'],
  | 'sales.invoice.title'
  | 'sales.creditNote.title'
  | 'purchase.invoice.title'
  | 'purchase.debitNote.title'
> = {
  sales_invoice: 'sales.invoice.title',
  sales_credit_note: 'sales.creditNote.title',
  purchase_invoice: 'purchase.invoice.title',
  purchase_debit_note: 'purchase.debitNote.title',
};

function lineKey(line: FinanceAgingLineDto): string {
  return `${line.docType}:${line.id}`;
}

export function FinanceAgingSection() {
  const t = useT();
  const [ar, setAr] = useState<FinanceAgingSummaryDto | null>(null);
  const [ap, setAp] = useState<FinanceAgingSummaryDto | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});
  const [asOfDate, setAsOfDate] = useState('');

  const customerMap = useMemo(() => new Map(customers.map((row) => [row.id, row])), [customers]);
  const vendorMap = useMemo(() => new Map(vendors.map((row) => [row.id, row])), [vendors]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextAr, nextAp, nextCustomers, nextVendors, nextBankAccounts] = await Promise.all([
        financeAgingApi.ar({ page: 1, pageSize: 20, asOf: asOfDate || undefined }),
        financeAgingApi.ap({ page: 1, pageSize: 20, asOf: asOfDate || undefined }),
        salesApi.listCustomers({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        bankAccountApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
      ]);
      setAr(nextAr);
      setAp(nextAp);
      setCustomers(nextCustomers);
      setVendors(nextVendors);
      setBankAccounts(nextBankAccounts);
      setPayAmounts((prev) => {
        const next: Record<string, string> = {};
        for (const line of [...nextAr.lines, ...nextAp.lines]) {
          const key = lineKey(line);
          next[key] = prev[key] ?? formatMoney(Math.abs(line.openAmount));
        }
        return next;
      });
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [asOfDate, t]);

  function seedPayAmounts(lines: FinanceAgingLineDto[]) {
    setPayAmounts((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        const key = lineKey(line);
        if (next[key] == null) {
          next[key] = formatMoney(Math.abs(line.openAmount));
        }
      }
      return next;
    });
  }

  async function loadArAging(page: number) {
    setPageBusy('ar-aging');
    setError(null);
    try {
      const next = await financeAgingApi.ar({
        page,
        pageSize: 20,
        asOf: asOfDate || undefined,
      });
      setAr(next);
      seedPayAmounts(next.lines);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadApAging(page: number) {
    setPageBusy('ap-aging');
    setError(null);
    try {
      const next = await financeAgingApi.ap({
        page,
        pageSize: 20,
        asOf: asOfDate || undefined,
      });
      setAp(next);
      seedPayAmounts(next.lines);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onPay(line: FinanceAgingLineDto) {
    const key = lineKey(line);
    const amount = Number(payAmounts[key] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.openDocs.amountInvalid'));
      return;
    }
    const bankAccountId = payBanks[key]?.trim() || undefined;
    setBusyId(key);
    setError(null);
    setMessage(null);
    try {
      if (line.docType === 'sales_invoice') {
        const updated = await salesInvoiceApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(
          t('finance.openDocs.received', {
            number: updated.number,
            amount: amount,
          }),
        );
      } else if (line.docType === 'sales_credit_note') {
        const updated = await salesCreditNoteApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(
          t('finance.openDocs.refunded', {
            number: updated.number,
            amount: amount,
          }),
        );
      } else if (line.docType === 'purchase_invoice') {
        const updated = await purchaseInvoiceApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(
          t('finance.openDocs.paid', {
            number: updated.number,
            amount: amount,
          }),
        );
      } else {
        const updated = await purchaseDebitNoteApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(
          t('finance.openDocs.offset', {
            number: updated.number,
            amount: amount,
          }),
        );
      }
      setPayBanks((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function renderBuckets(summary: FinanceAgingSummaryDto | null, title: string) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!hasLoaded && loading && !summary ? (
            <CardsSkeleton count={4} className="xl:grid-cols-4" />
          ) : !summary ? (
            <div className="min-h-36">
              <p className="status-msg">{t('finance.aging.empty')}</p>
            </div>
          ) : (
            <>
              <p className="status-msg">
                {t('finance.aging.summary', {
                  total: formatMoney(summary.totalOpenAmount),
                  invoice: formatMoney(summary.invoiceOpenAmount),
                  note: formatMoney(summary.noteOpenAmount),
                  asOf: new Date(summary.asOf).toLocaleString(),
                })}
              </p>
              <div className="form-grid">
                {summary.buckets.map((row) => (
                  <div
                    key={row.bucket}
                    className="bg-muted/30 ring-foreground/5 rounded-lg px-3 py-2 ring-1"
                  >
                    <div className="text-muted-foreground text-xs">
                      {t(BUCKET_KEYS[row.bucket])}
                    </div>
                    <div className="num text-lg font-semibold">{formatMoney(row.openAmount)}</div>
                    <div className="status-msg">
                      {t('finance.aging.count', { count: row.count })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  function renderLines(summary: FinanceAgingSummaryDto | null, side: 'ar' | 'ap') {
    const partnerLabel = side === 'ar' ? t('sales.customers.title') : t('inventory.vendor');
    const payLabel =
      side === 'ar'
        ? (docType: FinanceAgingLineDto['docType']) =>
            docType === 'sales_credit_note' ? t('sales.creditNote.refund') : t('sales.invoice.pay')
        : (docType: FinanceAgingLineDto['docType']) =>
            docType === 'purchase_debit_note'
              ? t('purchase.debitNote.refund')
              : t('purchase.invoice.pay');
    const busyKey = side === 'ar' ? 'ar-aging' : 'ap-aging';
    const onPageChange = side === 'ar' ? loadArAging : loadApAging;

    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {side === 'ar' ? t('finance.openDocs.arTitle') : t('finance.openDocs.apTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!hasLoaded && loading && !summary ? (
            <TableSkeleton />
          ) : !summary || (summary.lines.length === 0 && summary.linesMeta.total === 0) ? (
            <div className="min-h-76">
              <p className="status-msg">{t('finance.openDocs.empty')}</p>
            </div>
          ) : (
            <>
              <Table className={loading || pageBusy === busyKey ? 'table table-busy' : 'table'}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common.type')}</TableHead>
                    <TableHead>{t('inventory.docNumber')}</TableHead>
                    <TableHead>{partnerLabel}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead className="num">{t('finance.openDocs.colOpen')}</TableHead>
                    <TableHead className="mono">{t('finance.openDocs.colDueDate')}</TableHead>
                    <TableHead className="num">{t('finance.openDocs.colDays')}</TableHead>
                    <TableHead>{t('finance.openDocs.colBucket')}</TableHead>
                    <TableHead>{t('finance.openDocs.colPay')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.lines.map((line) => {
                    const key = lineKey(line);
                    const partner =
                      side === 'ar'
                        ? customerMap.get(line.partnerId)
                        : vendorMap.get(line.partnerId);
                    return (
                      <TableRow key={key}>
                        <TableCell>{t(DOC_TYPE_KEYS[line.docType])}</TableCell>
                        <TableCell className="mono">{line.number}</TableCell>
                        <TableCell>
                          {partner
                            ? `${partner.code} · ${partner.name}`
                            : line.partnerId.slice(0, 8)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={line.status} />
                        </TableCell>
                        <TableCell className="num">{formatMoney(line.openAmount)}</TableCell>
                        <TableCell className="mono">{line.dueDate ?? '—'}</TableCell>
                        <TableCell className="num">{line.daysOutstanding}</TableCell>
                        <TableCell>{t(BUCKET_KEYS[line.bucket])}</TableCell>
                        <TableCell>
                          <div className="form-actions">
                            <Input
                              className="num"
                              name="payAmounts"
                              autoComplete="off"
                              type="number"
                              min="0"
                              step="any"
                              aria-label={t('finance.openDocs.payAmountAria', {
                                action: payLabel(line.docType),
                                number: line.number,
                              })}
                              value={payAmounts[key] ?? ''}
                              onChange={(e) =>
                                setPayAmounts((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                            />
                            {line.docType === 'purchase_invoice' ||
                            line.docType === 'purchase_debit_note' ||
                            line.docType === 'sales_invoice' ||
                            line.docType === 'sales_credit_note' ? (
                              <NativeSelect
                                className="max-w-40"
                                aria-label={
                                  line.docType === 'sales_invoice' ||
                                  line.docType === 'sales_credit_note'
                                    ? t('sales.invoice.payBank')
                                    : t('purchase.invoice.payBank')
                                }
                                value={payBanks[key] ?? ''}
                                onChange={(e) =>
                                  setPayBanks((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                              >
                                <NativeSelectOption value="">
                                  {line.docType === 'sales_invoice' ||
                                  line.docType === 'sales_credit_note'
                                    ? t('sales.invoice.payBankDefault')
                                    : t('purchase.invoice.payBankDefault')}
                                </NativeSelectOption>
                                {bankAccounts
                                  .filter((bank) => bank.isActive)
                                  .map((bank) => (
                                    <NativeSelectOption key={bank.id} value={bank.id}>
                                      {bank.code} · {bank.name}
                                    </NativeSelectOption>
                                  ))}
                              </NativeSelect>
                            ) : null}
                            <Button
                              type="button"
                              disabled={busyId === key}
                              onClick={() => void onPay(line)}
                            >
                              {busyId === key ? '…' : payLabel(line.docType)}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <Pager
                page={summary.linesMeta.page}
                totalPages={summary.linesMeta.totalPages}
                total={summary.linesMeta.total}
                busy={pageBusy === busyKey}
                onChange={(page) => void onPageChange(page)}
              />
            </>
          )}
        </CardContent>
      </Card>
    );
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
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-2.5">
          <span className="text-muted-foreground text-xs">{t('finance.aging.asOfLabel')}</span>
          <Input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />
        </label>
        {asOfDate ? (
          <Button type="button" variant="secondary" onClick={() => setAsOfDate('')}>
            {t('finance.aging.asOfClear')}
          </Button>
        ) : null}
        <p className="status-msg m-0">{t('finance.aging.asOfHint')}</p>
      </div>
      {renderBuckets(ar, t('finance.aging.arTitle'))}
      {renderLines(ar, 'ar')}
      {renderBuckets(ap, t('finance.aging.apTitle'))}
      {renderLines(ap, 'ap')}
    </>
  );
}
