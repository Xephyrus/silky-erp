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
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseReturnDto,
  VendorDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { organizationApi, purchaseDebitNoteApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { formatMoney } from './purchase-helpers';

function sumNoteUsage(rows: { amount: number; reversedAt?: string | null }[] | undefined): number {
  return (rows ?? [])
    .filter((row) => !row.reversedAt)
    .reduce((sum, row) => sum + Number(row.amount), 0);
}

type PurchaseDebitNotesPanelProps = {
  debitNotes: PurchaseDebitNoteDto[];
  debitNotesPage: number;
  debitNotesMeta: PageMeta | null;
  pageBusy: boolean;
  debitableReturns: PurchaseReturnDto[];
  openInvoices: PurchaseInvoiceDto[];
  bankAccounts: BankAccountDto[];
  vendorMap: Map<string, VendorDto>;
  returnNumberById: Map<string, string>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function PurchaseDebitNotesPanel({
  debitNotes,
  debitNotesPage,
  debitNotesMeta,
  pageBusy,
  debitableReturns,
  openInvoices,
  bankAccounts,
  vendorMap,
  returnNumberById,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: PurchaseDebitNotesPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dnReturnId, setDnReturnId] = useState('');
  const [dnNotes, setDnNotes] = useState('');
  const [dnCurrency, setDnCurrency] = useState('CNY');
  const [dnExchangeRate, setDnExchangeRate] = useState('1');
  const [dnRefundAmounts, setDnRefundAmounts] = useState<Record<string, string>>({});
  const [dnPayBanks, setDnPayBanks] = useState<Record<string, string>>({});
  const [dnApplyInvoiceById, setDnApplyInvoiceById] = useState<Record<string, string>>({});
  const [dnApplyAmounts, setDnApplyAmounts] = useState<Record<string, string>>({});
  const [requireSameSource, setRequireSameSource] = useState(false);

  useEffect(() => {
    setDnReturnId((value) => value || debitableReturns[0]?.id || '');
  }, [debitableReturns]);

  useEffect(() => {
    let cancelled = false;
    void organizationApi
      .currentTenant()
      .then((tenant) => {
        if (!cancelled) setRequireSameSource(Boolean(tenant?.cnDnRequireSameSource));
      })
      .catch(() => {
        if (!cancelled) setRequireSameSource(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onCreatePurchaseDebitNote(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!dnReturnId) {
      onError(t('purchase.debitNote.returnRequired'));
      return;
    }
    setBusyId('create-dn');
    try {
      const rate = Number(dnExchangeRate);
      const created = await purchaseDebitNoteApi.create({
        purchaseReturnId: dnReturnId,
        notes: dnNotes.trim() || undefined,
        currency: dnCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
      });
      onMessage(t('purchase.debitNote.created', { number: created.number }));
      setDnNotes('');
      setDnCurrency('CNY');
      setDnExchangeRate('1');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseDebitNoteAction(
    doc: PurchaseDebitNoteDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseDebitNoteApi.delete(doc.id);
        onMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await purchaseDebitNoteApi.submit(doc.id);
        onMessage(
          t('purchase.debitNote.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await purchaseDebitNoteApi.cancel(doc.id);
        onMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchaseDebitRefund(doc: PurchaseDebitNoteDto) {
    onError(null);
    onMessage(null);
    const amount = Number(dnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('purchase.debitNote.refundAmountInvalid'));
      return;
    }
    setBusyId(`dn-pay-${doc.id}`);
    try {
      const bankAccountId = dnPayBanks[doc.id]?.trim() || undefined;
      const updated = await purchaseDebitNoteApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      onMessage(
        t('purchase.debitNote.refunded', {
          number: updated.number,
          amount: formatMoney(amount),
          refunded: formatMoney(sumNoteUsage(updated.payments)),
          applied: formatMoney(sumNoteUsage(updated.applications)),
          paid: formatMoney(updated.paidAmount),
          total: formatMoney(updated.totalAmount),
          status: updated.status,
        }),
      );
      setDnRefundAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setDnPayBanks((prev) => {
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

  async function onApplyPurchaseDebitNote(doc: PurchaseDebitNoteDto) {
    onError(null);
    onMessage(null);
    const purchaseInvoiceId = dnApplyInvoiceById[doc.id]?.trim() || '';
    const amount = Number(dnApplyAmounts[doc.id] ?? '');
    if (!purchaseInvoiceId) {
      onError(t('purchase.debitNote.applyInvoiceRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('purchase.debitNote.applyAmountInvalid'));
      return;
    }
    const targetInvoice = openInvoices.find((inv) => inv.id === purchaseInvoiceId);
    if (requireSameSource) {
      if (!doc.purchaseOrderId || !targetInvoice?.purchaseOrderId) {
        onError(t('purchase.debitNote.sourceOrderRequired'));
        return;
      }
      if (doc.purchaseOrderId !== targetInvoice.purchaseOrderId) {
        onError(t('purchase.debitNote.sourceOrderMismatch'));
        return;
      }
    } else if (
      doc.purchaseOrderId &&
      targetInvoice?.purchaseOrderId &&
      doc.purchaseOrderId !== targetInvoice.purchaseOrderId
    ) {
      if (!window.confirm(t('purchase.debitNote.sourceMismatchConfirm'))) return;
    }
    setBusyId(`dn-apply-${doc.id}`);
    try {
      const updated = await purchaseDebitNoteApi.apply(doc.id, {
        purchaseInvoiceId,
        amount,
      });
      onMessage(
        t('purchase.debitNote.applied', {
          number: updated.number,
          amount: formatMoney(amount),
          refunded: formatMoney(sumNoteUsage(updated.payments)),
          applied: formatMoney(sumNoteUsage(updated.applications)),
          paid: formatMoney(updated.paidAmount),
          total: formatMoney(updated.totalAmount),
          status: updated.status,
        }),
      );
      setDnApplyAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setDnApplyInvoiceById((prev) => {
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

  async function onReversePurchaseDebitApplication(
    doc: PurchaseDebitNoteDto,
    applicationId: string,
  ) {
    if (!window.confirm(t('finance.application.reverseConfirm'))) return;
    onError(null);
    onMessage(null);
    setBusyId(`dn-reverse-${applicationId}`);
    try {
      await purchaseDebitNoteApi.reverseApplication(doc.id, applicationId);
      onMessage(t('finance.application.reversedSuccess'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('purchase.debitNote.title')}</h2>
      <p className="status-msg mt-0">{t('purchase.debitNote.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreatePurchaseDebitNote}>
        <label>
          {t('purchase.return.title')}
          <NativeSelect
            name="dnReturnId"
            className="w-full"
            value={dnReturnId}
            onChange={(e) => setDnReturnId(e.target.value)}
            required
          >
            <NativeSelectOption value="">{t('purchase.debitNote.selectReturn')}</NativeSelectOption>
            {debitableReturns.map((doc) => (
              <NativeSelectOption key={doc.id} value={doc.id}>
                {doc.number} · {doc.status}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('finance.fx.currency')}
          <Input
            value={dnCurrency}
            onChange={(e) => setDnCurrency(e.target.value.toUpperCase())}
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
            value={dnExchangeRate}
            onChange={(e) => setDnExchangeRate(e.target.value)}
          />
        </label>
        <label>
          {t('common.notes')}
          <Input
            name="dnNotes"
            value={dnNotes}
            onChange={(e) => setDnNotes(e.target.value)}
            placeholder={t('common.optional')}
          />
        </label>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-dn'}>
            {t('purchase.debitNote.createDraft')}
          </Button>
        </div>
      </form>

      {debitNotes.length === 0 ? (
        <p className="status-msg">{t('purchase.debitNote.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('inventory.vendor')}</TableHead>
              <TableHead>{t('purchase.return.shortLabel')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('finance.fx.currency')}</TableHead>
              <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
              <TableHead className="num">{t('purchase.debitNote.colAmount')}</TableHead>
              <TableHead className="num">{t('purchase.debitNote.colRefunded')}</TableHead>
              <TableHead className="num">{t('purchase.debitNote.colApplied')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {debitNotes.map((doc) => {
              const vendor = vendorMap.get(doc.vendorId);
              const canRefund = doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
              const refundedAmount = sumNoteUsage(doc.payments);
              const appliedAmount = sumNoteUsage(doc.applications);
              const openBalance = Math.max(
                0,
                Math.round(
                  (Number(doc.totalAmount) - Number(doc.paidAmount) + Number.EPSILON) * 10000,
                ) / 10000,
              );
              const selectedInvoice = openInvoices.find(
                (inv) => inv.id === dnApplyInvoiceById[doc.id],
              );
              const sourceMismatch = Boolean(
                doc.purchaseOrderId &&
                selectedInvoice?.purchaseOrderId &&
                doc.purchaseOrderId !== selectedInvoice.purchaseOrderId,
              );
              return (
                <TableRow key={doc.id}>
                  <TableCell className="mono">{doc.number}</TableCell>
                  <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                  <TableCell className="mono">
                    {returnNumberById.get(doc.purchaseReturnId) ?? doc.purchaseReturnId.slice(0, 8)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={doc.status} />
                  </TableCell>
                  <TableCell className="mono">{doc.currency}</TableCell>
                  <TableCell className="num">{formatMoney(doc.exchangeRate)}</TableCell>
                  <TableCell className="num">{formatMoney(doc.totalAmount)}</TableCell>
                  <TableCell className="num">{formatMoney(refundedAmount)}</TableCell>
                  <TableCell className="num">{formatMoney(appliedAmount)}</TableCell>
                  <TableCell>
                    <div className="form-actions">
                      {doc.status === 'DRAFT' ? (
                        <>
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseDebitNoteAction(doc, 'submit')}
                          >
                            {t('purchase.debitNote.submit')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseDebitNoteAction(doc, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : null}
                      {doc.status === 'PENDING_APPROVAL' ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canRefund ? (
                        <>
                          <NativeSelect
                            className="max-w-44"
                            aria-label={t('purchase.debitNote.applyInvoice')}
                            value={dnApplyInvoiceById[doc.id] ?? ''}
                            onChange={(e) =>
                              setDnApplyInvoiceById((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                          >
                            <NativeSelectOption value="">
                              {t('purchase.debitNote.applyInvoicePlaceholder')}
                            </NativeSelectOption>
                            {openInvoices
                              .filter(
                                (inv) =>
                                  inv.vendorId === doc.vendorId &&
                                  (inv.currency ?? 'CNY') === (doc.currency ?? 'CNY') &&
                                  (!requireSameSource ||
                                    Boolean(
                                      doc.purchaseOrderId &&
                                        inv.purchaseOrderId &&
                                        doc.purchaseOrderId === inv.purchaseOrderId,
                                    )),
                              )
                              .map((inv) => (
                                <NativeSelectOption key={inv.id} value={inv.id}>
                                  {inv.number} ·{' '}
                                  {formatMoney(Number(inv.totalAmount) - Number(inv.paidAmount))}
                                  {!requireSameSource &&
                                  doc.purchaseOrderId &&
                                  inv.purchaseOrderId &&
                                  doc.purchaseOrderId !== inv.purchaseOrderId
                                    ? ` · ${t('purchase.debitNote.sourceMismatchShort')}`
                                    : ''}
                                </NativeSelectOption>
                              ))}
                          </NativeSelect>
                          {requireSameSource && !doc.purchaseOrderId ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('purchase.debitNote.sourceMismatchHintLockedMissing')}
                            </span>
                          ) : null}
                          {requireSameSource && doc.purchaseOrderId ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('purchase.debitNote.sourceMismatchHintLocked')}
                            </span>
                          ) : null}
                          {!requireSameSource && sourceMismatch ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('purchase.debitNote.sourceMismatchHint')}
                            </span>
                          ) : null}
                          <Input
                            name="dnApplyAmounts"
                            className="max-w-28"
                            value={dnApplyAmounts[doc.id] ?? String(openBalance || '')}
                            onChange={(e) =>
                              setDnApplyAmounts((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                            placeholder={t('purchase.debitNote.applyAmountPlaceholder')}
                          />
                          <Button
                            disabled={busyId === `dn-apply-${doc.id}`}
                            onClick={() => void onApplyPurchaseDebitNote(doc)}
                          >
                            {t('purchase.debitNote.apply')}
                          </Button>
                          <Input
                            name="dnRefundAmounts"
                            className="max-w-28"
                            value={dnRefundAmounts[doc.id] ?? String(openBalance || '')}
                            onChange={(e) =>
                              setDnRefundAmounts((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                            placeholder={t('purchase.debitNote.refundPlaceholder')}
                          />
                          <NativeSelect
                            className="max-w-40"
                            aria-label={t('purchase.invoice.payBank')}
                            value={dnPayBanks[doc.id] ?? ''}
                            onChange={(e) =>
                              setDnPayBanks((prev) => ({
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
                            disabled={busyId === `dn-pay-${doc.id}`}
                            onClick={() => void onRecordPurchaseDebitRefund(doc)}
                          >
                            {t('purchase.debitNote.refund')}
                          </Button>
                        </>
                      ) : null}
                      {(doc.applications ?? []).length > 0 ? (
                        <div className="grid w-full gap-1">
                          {doc.applications.map((application) => (
                            <div
                              key={application.id}
                              className={
                                application.reversedAt
                                  ? 'text-muted-foreground flex flex-wrap items-center gap-2 text-xs line-through'
                                  : 'flex flex-wrap items-center gap-2 text-xs'
                              }
                            >
                              <span>
                                {t('finance.application.entry', {
                                  id: application.purchaseInvoiceId.slice(0, 8),
                                  amount: formatMoney(application.amount),
                                })}
                              </span>
                              {application.reversedAt ? (
                                <span>{t('finance.application.reversed')}</span>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={busyId === `dn-reverse-${application.id}`}
                                  onClick={() =>
                                    void onReversePurchaseDebitApplication(doc, application.id)
                                  }
                                >
                                  {t('finance.application.reverse')}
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
        page={debitNotesPage}
        totalPages={debitNotesMeta?.totalPages ?? 1}
        total={debitNotesMeta?.total ?? debitNotes.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />
    </div>
  );
}
