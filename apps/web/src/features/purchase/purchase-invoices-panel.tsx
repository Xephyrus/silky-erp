'use client';

import { Fragment, useEffect, useState, type SubmitEvent } from 'react';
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
  PageMeta,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  TaxRateDto,
  VendorDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { purchaseInvoiceApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { formatMoney } from './purchase-helpers';

type PurchaseInvoicesPanelProps = {
  invoices: PurchaseInvoiceDto[];
  invoicesPage: number;
  invoicesMeta: PageMeta | null;
  pageBusy: boolean;
  billablePos: PurchaseOrderDto[];
  taxRates: TaxRateDto[];
  bankAccounts: BankAccountDto[];
  vendorMap: Map<string, VendorDto>;
  orderNumberById: Map<string, string>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function PurchaseInvoicesPanel({
  invoices,
  invoicesPage,
  invoicesMeta,
  pageBusy,
  billablePos,
  taxRates,
  bankAccounts,
  vendorMap,
  orderNumberById,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: PurchaseInvoicesPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invPoId, setInvPoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [invCurrency, setInvCurrency] = useState('CNY');
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [invDueDate, setInvDueDate] = useState('');
  const [dueDateByInvoice, setDueDateByInvoice] = useState<Record<string, string>>({});
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});
  const [draftLinesByInv, setDraftLinesByInv] = useState<
    Record<string, Array<{ purchaseOrderLineId: string; quantity: string; unitPrice: string }>>
  >({});

  useEffect(() => {
    setInvPoId((value) => value || billablePos[0]?.id || '');
  }, [billablePos]);

  useEffect(() => {
    setDraftLinesByInv((prev) => {
      const next = { ...prev };
      for (const doc of invoices) {
        if (doc.status !== 'DRAFT') {
          delete next[doc.id];
          continue;
        }
        if (!next[doc.id]) {
          next[doc.id] = (doc.lines ?? []).map((line) => ({
            purchaseOrderLineId: line.purchaseOrderLineId,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
          }));
        }
      }
      return next;
    });
  }, [invoices]);

  useEffect(() => {
    setInvTaxRateId(
      (value) =>
        value ||
        taxRates.find((rate) => rate.isDefault && rate.isActive)?.id ||
        taxRates.find((rate) => rate.isActive)?.id ||
        '',
    );
  }, [taxRates]);

  async function onCreatePurchaseInvoice(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!invPoId) {
      onError(t('purchase.invoice.poRequired'));
      return;
    }
    setBusyId('create-pinv');
    try {
      const rate = Number(invExchangeRate);
      const created = await purchaseInvoiceApi.create({
        purchaseOrderId: invPoId,
        notes: invNotes.trim() || undefined,
        taxRateId: invTaxRateId || undefined,
        currency: invCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
        dueDate: invDueDate.trim() || undefined,
      });
      onMessage(
        t('purchase.invoice.created', {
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

  function poLineHint(doc: PurchaseInvoiceDto, poLineId: string) {
    const order = billablePos.find((row) => row.id === doc.purchaseOrderId);
    const line = order?.lines?.find((row) => row.id === poLineId);
    if (!line) return null;
    return {
      received: Number(line.receivedQuantity),
      unitPrice: Number(line.unitPrice),
    };
  }

  async function onSaveInvoiceLines(doc: PurchaseInvoiceDto) {
    const rows = draftLinesByInv[doc.id] ?? [];
    setBusyId(`lines-${doc.id}`);
    onError(null);
    onMessage(null);
    try {
      const updated =
        rows.length === 0
          ? await purchaseInvoiceApi.update(doc.id, {
              // Legacy bills created before invoice lines existed have no rows.
              // Re-save their currency/rate to trigger server-side seeding from
              // the PO's still-uninvoiced received quantity.
              currency: doc.currency ?? 'CNY',
              exchangeRate: Number(doc.exchangeRate ?? 1),
            })
          : await purchaseInvoiceApi.update(doc.id, {
              lines: rows.map((row) => ({
                purchaseOrderLineId: row.purchaseOrderLineId,
                quantity: Number(row.quantity),
                unitPrice: Number(row.unitPrice),
              })),
            });
      onMessage(
        t('purchase.invoice.linesSaved', {
          number: updated.number,
          gross: formatMoney(updated.totalAmount),
        }),
      );
      setDraftLinesByInv((prev) => {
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

  async function onSavePurchaseInvoiceDueDate(doc: PurchaseInvoiceDto) {
    const raw = (dueDateByInvoice[doc.id] ?? doc.dueDate ?? '').trim();
    setBusyId(`due-${doc.id}`);
    onError(null);
    onMessage(null);
    try {
      const updated = await purchaseInvoiceApi.update(doc.id, {
        dueDate: raw || null,
      });
      onMessage(
        t('purchase.invoice.dueDateSaved', {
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

  async function runPurchaseInvoiceAction(
    doc: PurchaseInvoiceDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseInvoiceApi.delete(doc.id);
        onMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await purchaseInvoiceApi.submit(doc.id);
        onMessage(
          t('purchase.invoice.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await purchaseInvoiceApi.cancel(doc.id);
        onMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchasePayment(doc: PurchaseInvoiceDto) {
    onError(null);
    onMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('purchase.invoice.payAmountInvalid'));
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const bankAccountId = payBanks[doc.id]?.trim() || undefined;
      const updated = await purchaseInvoiceApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      onMessage(
        t('purchase.invoice.paid', {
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

  async function onReversePurchasePayment(doc: PurchaseInvoiceDto, paymentId: string) {
    if (!window.confirm(t('finance.payment.reverseConfirm'))) return;
    onError(null);
    onMessage(null);
    setBusyId(`pay-reverse-${paymentId}`);
    try {
      await purchaseInvoiceApi.reversePayment(doc.id, paymentId);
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
      <h2>{t('purchase.invoice.title')}</h2>
      <p className="status-msg mt-0">{t('purchase.invoice.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreatePurchaseInvoice}>
        <label>
          {t('purchase.po.title')}
          <NativeSelect
            name="invPoId"
            className="w-full"
            value={invPoId}
            onChange={(e) => setInvPoId(e.target.value)}
            required
          >
            <NativeSelectOption value="">{t('purchase.invoice.selectPo')}</NativeSelectOption>
            {billablePos.map((order) => (
              <NativeSelectOption key={order.id} value={order.id}>
                {order.number} · {order.status}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('purchase.invoice.taxRate')}
          <NativeSelect
            name="invTaxRateId"
            className="w-full"
            value={invTaxRateId}
            onChange={(e) => setInvTaxRateId(e.target.value)}
          >
            <NativeSelectOption value="">{t('purchase.invoice.noTax')}</NativeSelectOption>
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
          {t('purchase.invoice.colDueDate')}
          <Input
            name="invDueDate"
            type="date"
            value={invDueDate}
            onChange={(e) => setInvDueDate(e.target.value)}
          />
        </label>
        <p className="status-msg mt-0 w-full">{t('purchase.invoice.dueDateOverrideHint')}</p>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-pinv'}>
            {t('purchase.invoice.createDraft')}
          </Button>
        </div>
      </form>

      {invoices.length === 0 ? (
        <p className="status-msg">{t('purchase.invoice.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('inventory.vendor')}</TableHead>
              <TableHead>{t('purchase.po.title')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('finance.fx.currency')}</TableHead>
              <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
              <TableHead className="num">{t('purchase.invoice.colNet')}</TableHead>
              <TableHead className="num">{t('purchase.invoice.colTax')}</TableHead>
              <TableHead className="num">{t('purchase.invoice.colGross')}</TableHead>
              <TableHead className="num">{t('purchase.invoice.colPaid')}</TableHead>
              <TableHead className="mono">{t('purchase.invoice.colDueDate')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((doc) => {
              const vendor = vendorMap.get(doc.vendorId);
              const canPay = doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
              const openBalance = Math.max(
                0,
                Math.round(
                  (Number(doc.totalAmount) - Number(doc.paidAmount) + Number.EPSILON) * 10000,
                ) / 10000,
              );
              const lineDrafts =
                draftLinesByInv[doc.id] ??
                (doc.lines ?? []).map((line) => ({
                  purchaseOrderLineId: line.purchaseOrderLineId,
                  quantity: String(line.quantity),
                  unitPrice: String(line.unitPrice),
                }));
              return (
                <Fragment key={doc.id}>
                  <TableRow>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                    <TableCell className="mono">
                      {orderNumberById.get(doc.purchaseOrderId) ?? doc.purchaseOrderId.slice(0, 8)}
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
                              aria-label={t('purchase.invoice.colDueDate')}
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
                              onClick={() => void onSavePurchaseInvoiceDueDate(doc)}
                            >
                              {t('purchase.invoice.saveDueDate')}
                            </Button>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'submit')}
                            >
                              {t('purchase.invoice.submit')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === `lines-${doc.id}`}
                              onClick={() => void onSaveInvoiceLines(doc)}
                            >
                              {t('purchase.invoice.saveLines')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'PENDING_APPROVAL' ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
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
                              placeholder={t('purchase.invoice.payPlaceholder')}
                            />
                            <NativeSelect
                              className="max-w-40"
                              aria-label={t('purchase.invoice.payBank')}
                              value={payBanks[doc.id] ?? ''}
                              onChange={(e) =>
                                setPayBanks((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                            >
                              <NativeSelectOption value="">
                                {t('purchase.invoice.payBankDefault')}
                              </NativeSelectOption>
                              {bankAccounts.map((bank) => (
                                <NativeSelectOption key={bank.id} value={bank.id}>
                                  {bank.code} · {bank.name}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <Button
                              disabled={busyId === `pay-${doc.id}`}
                              onClick={() => void onRecordPurchasePayment(doc)}
                            >
                              {t('purchase.invoice.pay')}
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
                                    onClick={() => void onReversePurchasePayment(doc, payment.id)}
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
                  {(doc.status === 'DRAFT' ? lineDrafts : (doc.lines ?? [])).length > 0 ? (
                    <TableRow key={`${doc.id}-lines`}>
                      <TableCell colSpan={12}>
                        <div className="grid gap-2 py-1">
                          {(doc.status === 'DRAFT' ? lineDrafts : (doc.lines ?? [])).map(
                            (line, index) => {
                              const poLineId =
                                'purchaseOrderLineId' in line ? line.purchaseOrderLineId : '';
                              const hint = poLineHint(doc, poLineId);
                              const qty =
                                doc.status === 'DRAFT'
                                  ? (line as { quantity: string }).quantity
                                  : String((line as { quantity: number }).quantity);
                              const unitPrice =
                                doc.status === 'DRAFT'
                                  ? (line as { unitPrice: string }).unitPrice
                                  : String((line as { unitPrice: number }).unitPrice);
                              const amount =
                                doc.status === 'DRAFT'
                                  ? Number(qty) * Number(unitPrice)
                                  : Number((line as { amount: number }).amount);
                              return (
                                <div
                                  key={`${doc.id}-${poLineId}-${index}`}
                                  className="form-grid items-end border-t pt-2"
                                >
                                  <div className="text-muted-foreground text-xs">
                                    {poLineId.slice(0, 8)}
                                    {hint
                                      ? ` · ${t('purchase.invoice.colPoReceived')} ${formatMoney(hint.received)} · ${t('purchase.invoice.colPoPrice')} ${formatMoney(hint.unitPrice)}`
                                      : ''}
                                  </div>
                                  {doc.status === 'DRAFT' ? (
                                    <>
                                      <label>
                                        {t('purchase.invoice.colLineQty')}
                                        <Input
                                          type="number"
                                          min="0"
                                          step="any"
                                          className="max-w-28"
                                          value={qty}
                                          onChange={(e) =>
                                            setDraftLinesByInv((prev) => {
                                              const rows = [...(prev[doc.id] ?? lineDrafts)];
                                              rows[index] = {
                                                ...rows[index]!,
                                                quantity: e.target.value,
                                              };
                                              return { ...prev, [doc.id]: rows };
                                            })
                                          }
                                        />
                                      </label>
                                      <label>
                                        {t('purchase.invoice.colLinePrice')}
                                        <Input
                                          type="number"
                                          min="0"
                                          step="any"
                                          className="max-w-28"
                                          value={unitPrice}
                                          onChange={(e) =>
                                            setDraftLinesByInv((prev) => {
                                              const rows = [...(prev[doc.id] ?? lineDrafts)];
                                              rows[index] = {
                                                ...rows[index]!,
                                                unitPrice: e.target.value,
                                              };
                                              return { ...prev, [doc.id]: rows };
                                            })
                                          }
                                        />
                                      </label>
                                    </>
                                  ) : (
                                    <div className="text-xs">
                                      {t('purchase.invoice.colLineQty')} {formatMoney(Number(qty))}{' '}
                                      · {t('purchase.invoice.colLinePrice')}{' '}
                                      {formatMoney(Number(unitPrice))}
                                    </div>
                                  )}
                                  <div className="num text-xs">
                                    {t('purchase.invoice.colLineAmount')}{' '}
                                    {formatMoney(Number.isFinite(amount) ? amount : 0)}
                                  </div>
                                </div>
                              );
                            },
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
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
