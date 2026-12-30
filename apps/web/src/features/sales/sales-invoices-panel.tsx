'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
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
import type {
  BankAccountDto,
  CustomerDto,
  PageMeta,
  SalesInvoiceDto,
  SalesOrderDto,
  TaxRateDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { salesInvoiceApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { formatMoney } from './sales-helpers';

type SalesInvoicesPanelProps = {
  invoices: SalesInvoiceDto[];
  invoicesPage: number;
  invoicesMeta: PageMeta | null;
  pageBusy: boolean;
  invoiceableSos: SalesOrderDto[];
  taxRates: TaxRateDto[];
  bankAccounts: BankAccountDto[];
  customerMap: Map<string, CustomerDto>;
  orderNumberById: Map<string, string>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function SalesInvoicesPanel({
  invoices,
  invoicesPage,
  invoicesMeta,
  pageBusy,
  invoiceableSos,
  taxRates,
  bankAccounts,
  customerMap,
  orderNumberById,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: SalesInvoicesPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invSoId, setInvSoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [invCurrency, setInvCurrency] = useState('CNY');
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [invDueDate, setInvDueDate] = useState('');
  const [dueDateByInvoice, setDueDateByInvoice] = useState<Record<string, string>>({});
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});

  useEffect(() => {
    setInvSoId((value) => value || invoiceableSos[0]?.id || '');
  }, [invoiceableSos]);

  useEffect(() => {
    setInvTaxRateId(
      (value) =>
        value ||
        taxRates.find((rate) => rate.isDefault && rate.isActive)?.id ||
        taxRates.find((rate) => rate.isActive)?.id ||
        '',
    );
  }, [taxRates]);

  async function onCreateSalesInvoice(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!invSoId) {
      onError(t('sales.invoice.soRequired'));
      return;
    }
    setBusyId('create-inv');
    try {
      const rate = Number(invExchangeRate);
      const created = await salesInvoiceApi.create({
        salesOrderId: invSoId,
        notes: invNotes.trim() || undefined,
        taxRateId: invTaxRateId || undefined,
        currency: invCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
        dueDate: invDueDate.trim() || undefined,
      });
      onMessage(
        t('sales.invoice.created', {
          number: created.number,
          net: created.netAmount,
          tax: created.taxAmount,
          gross: created.totalAmount,
        }),
      );
      setInvNotes('');
      setInvCurrency('CNY');
      setInvExchangeRate('1');
      setInvDueDate('');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesInvoiceAction(
    doc: SalesInvoiceDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesInvoiceApi.delete(doc.id);
        onMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await salesInvoiceApi.submit(doc.id);
        onMessage(
          t('sales.invoice.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await salesInvoiceApi.cancel(doc.id);
        onMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSaveSalesInvoiceDueDate(doc: SalesInvoiceDto) {
    const raw = (dueDateByInvoice[doc.id] ?? doc.dueDate ?? '').trim();
    setBusyId(`due-${doc.id}`);
    onError(null);
    onMessage(null);
    try {
      const updated = await salesInvoiceApi.update(doc.id, {
        dueDate: raw || null,
      });
      onMessage(
        t('sales.invoice.dueDateSaved', {
          number: updated.number,
          dueDate: updated.dueDate ?? '—',
        }),
      );
      setDueDateByInvoice((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesPayment(doc: SalesInvoiceDto) {
    onError(null);
    onMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('sales.invoice.payAmountInvalid'));
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const bankAccountId = payBanks[doc.id]?.trim() || undefined;
      const updated = await salesInvoiceApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      onMessage(
        t('sales.invoice.paid', {
          number: updated.number,
          amount,
          paid: updated.paidAmount,
          total: updated.totalAmount,
          status: updated.status,
        }),
      );
      setPayAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setPayBanks((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseSalesPayment(doc: SalesInvoiceDto, paymentId: string) {
    if (!window.confirm(t('finance.payment.reverseConfirm'))) return;
    onError(null);
    onMessage(null);
    setBusyId(`pay-reverse-${paymentId}`);
    try {
      await salesInvoiceApi.reversePayment(doc.id, paymentId);
      onMessage(t('finance.payment.reversedSuccess'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('sales.invoice.title')}</h2>
      <p className="status-msg mt-0">{t('sales.invoice.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateSalesInvoice}>
        <label>
          {t('sales.invoice.soLabel')}
          <NativeSelect
            name="invSoId"
            className="w-full"
            value={invSoId}
            onChange={(e) => setInvSoId(e.target.value)}
            required
          >
            <NativeSelectOption value="">{t('sales.invoice.selectSo')}</NativeSelectOption>
            {invoiceableSos.map((order) => (
              <NativeSelectOption key={order.id} value={order.id}>
                {order.number} · {order.status}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('sales.invoice.taxRate')}
          <NativeSelect
            name="invTaxRateId"
            className="w-full"
            value={invTaxRateId}
            onChange={(e) => setInvTaxRateId(e.target.value)}
          >
            <NativeSelectOption value="">{t('sales.invoice.noTax')}</NativeSelectOption>
            {taxRates
              .filter((rate) => rate.isActive)
              .map((rate) => (
                <NativeSelectOption key={rate.id} value={rate.id}>
                  {rate.code} · {(Number(rate.rate) * 100).toFixed(2)}%
                  {rate.isDefault ? t('common.defaultParen') : ''}
                </NativeSelectOption>
              ))}
          </NativeSelect>
        </label>
        <label>
          {t('finance.fx.currency')}
          <Input
            value={invCurrency}
            onChange={(e) => setInvCurrency(e.target.value.toUpperCase())}
            maxLength={3}
            placeholder="CNY"
          />
        </label>
        <label>
          {t('finance.fx.exchangeRate')}
          <Input
            type="number"
            min="0"
            step="any"
            value={invExchangeRate}
            onChange={(e) => setInvExchangeRate(e.target.value)}
          />
        </label>
        <label>
          {t('common.notes')}
          <Input
            name="invNotes"
            value={invNotes}
            onChange={(e) => setInvNotes(e.target.value)}
            placeholder={t('common.optional')}
          />
        </label>
        <label>
          {t('sales.invoice.colDueDate')}
          <Input
            name="invDueDate"
            type="date"
            value={invDueDate}
            onChange={(e) => setInvDueDate(e.target.value)}
          />
        </label>
        <p className="status-msg mt-0 w-full">{t('sales.invoice.dueDateOverrideHint')}</p>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-inv'}>
            {t('sales.invoice.createDraft')}
          </Button>
        </div>
      </form>

      {invoices.length === 0 ? (
        <p className="status-msg">{t('sales.invoice.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('sales.so.customer')}</TableHead>
              <TableHead>{t('sales.quote.colSalesOrder')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('finance.fx.currency')}</TableHead>
              <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
              <TableHead className="num">{t('sales.invoice.colNet')}</TableHead>
              <TableHead className="num">{t('sales.invoice.colTax')}</TableHead>
              <TableHead className="num">{t('sales.invoice.colGross')}</TableHead>
              <TableHead className="num">{t('sales.invoice.colPaid')}</TableHead>
              <TableHead className="mono">{t('sales.invoice.colDueDate')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((doc) => {
              const customer = customerMap.get(doc.customerId);
              const canPay = doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
              const openBalance = Math.max(
                0,
                Math.round(
                  (Number(doc.totalAmount) - Number(doc.paidAmount) + Number.EPSILON) * 10000,
                ) / 10000,
              );
              return (
                <TableRow key={doc.id}>
                  <TableCell className="mono">{doc.number}</TableCell>
                  <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                  <TableCell className="mono">
                    {orderNumberById.get(doc.salesOrderId) ?? doc.salesOrderId.slice(0, 8)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={doc.status} />
                  </TableCell>
                  <TableCell className="mono">{doc.currency}</TableCell>
                  <TableCell className="num">{formatMoney(doc.exchangeRate)}</TableCell>
                  <TableCell className="num">{formatMoney(doc.netAmount)}</TableCell>
                  <TableCell className="num">{formatMoney(doc.taxAmount)}</TableCell>
                  <TableCell className="num">{formatMoney(doc.totalAmount)}</TableCell>
                  <TableCell className="num">{formatMoney(doc.paidAmount)}</TableCell>
                  <TableCell className="mono">{doc.dueDate ?? '—'}</TableCell>
                  <TableCell>
                    <div className="form-actions">
                      {doc.status === 'DRAFT' ? (
                        <>
                          <Input
                            type="date"
                            className="max-w-36"
                            aria-label={t('sales.invoice.colDueDate')}
                            value={dueDateByInvoice[doc.id] ?? doc.dueDate ?? ''}
                            onChange={(e) =>
                              setDueDateByInvoice((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                          />
                          <Button
                            variant="secondary"
                            disabled={busyId === `due-${doc.id}`}
                            onClick={() => void onSaveSalesInvoiceDueDate(doc)}
                          >
                            {t('sales.invoice.saveDueDate')}
                          </Button>
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesInvoiceAction(doc, 'submit')}
                          >
                            {t('sales.invoice.submit')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesInvoiceAction(doc, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : null}
                      {doc.status === 'PENDING_APPROVAL' ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canPay ? (
                        <>
                          <Input
                            name="payAmounts"
                            className="max-w-28"
                            value={payAmounts[doc.id] ?? String(openBalance || '')}
                            onChange={(e) =>
                              setPayAmounts((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                            placeholder={t('sales.invoice.payPlaceholder')}
                          />
                          <NativeSelect
                            className="max-w-40"
                            aria-label={t('sales.invoice.payBank')}
                            value={payBanks[doc.id] ?? ''}
                            onChange={(e) =>
                              setPayBanks((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                          >
                            <NativeSelectOption value="">
                              {t('sales.invoice.payBankDefault')}
                            </NativeSelectOption>
                            {bankAccounts.map((bank) => (
                              <NativeSelectOption key={bank.id} value={bank.id}>
                                {bank.code} · {bank.name}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                          <Button
                            disabled={busyId === `pay-${doc.id}`}
                            onClick={() => void onRecordSalesPayment(doc)}
                          >
                            {t('sales.invoice.pay')}
                          </Button>
                        </>
                      ) : null}
                      {(doc.payments ?? []).length > 0 ? (
                        <div className="grid w-full gap-1">
                          {doc.payments.map((payment) => (
                            <div
                              key={payment.id}
                              className={
                                payment.reversedAt
                                  ? 'text-muted-foreground flex flex-wrap items-center gap-2 text-xs line-through'
                                  : 'flex flex-wrap items-center gap-2 text-xs'
                              }
                            >
                              <span>
                                {t('finance.payment.entry', {
                                  amount: formatMoney(payment.amount),
                                  paidAt: payment.paidAt.slice(0, 10),
                                })}
                              </span>
                              {payment.reversedAt ? (
                                <span>{t('finance.payment.reversed')}</span>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={busyId === `pay-reverse-${payment.id}`}
                                  onClick={() => void onReverseSalesPayment(doc, payment.id)}
                                >
                                  {t('finance.payment.reverse')}
                                </Button>
                              )}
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
        page={invoicesPage}
        totalPages={invoicesMeta?.totalPages ?? 1}
        total={invoicesMeta?.total ?? invoices.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />
    </div>
  );
}
