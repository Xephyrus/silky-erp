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
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesReturnDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { organizationApi, salesCreditNoteApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { formatMoney } from './sales-helpers';

function sumNoteUsage(rows: { amount: number; reversedAt?: string | null }[] | undefined): number {
  return (rows ?? [])
    .filter((row) => !row.reversedAt)
    .reduce((sum, row) => sum + Number(row.amount), 0);
}

type SalesCreditNotesPanelProps = {
  creditNotes: SalesCreditNoteDto[];
  creditNotesPage: number;
  creditNotesMeta: PageMeta | null;
  pageBusy: boolean;
  creditableReturns: SalesReturnDto[];
  openInvoices: SalesInvoiceDto[];
  bankAccounts: BankAccountDto[];
  customerMap: Map<string, CustomerDto>;
  returnNumberById: Map<string, string>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function SalesCreditNotesPanel({
  creditNotes,
  creditNotesPage,
  creditNotesMeta,
  pageBusy,
  creditableReturns,
  openInvoices,
  bankAccounts,
  customerMap,
  returnNumberById,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: SalesCreditNotesPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cnReturnId, setCnReturnId] = useState('');
  const [cnNotes, setCnNotes] = useState('');
  const [cnCurrency, setCnCurrency] = useState('CNY');
  const [cnExchangeRate, setCnExchangeRate] = useState('1');
  const [cnRefundAmounts, setCnRefundAmounts] = useState<Record<string, string>>({});
  const [cnPayBanks, setCnPayBanks] = useState<Record<string, string>>({});
  const [cnApplyInvoiceById, setCnApplyInvoiceById] = useState<Record<string, string>>({});
  const [cnApplyAmounts, setCnApplyAmounts] = useState<Record<string, string>>({});
  const [requireSameSource, setRequireSameSource] = useState(false);

  useEffect(() => {
    setCnReturnId((value) => value || creditableReturns[0]?.id || '');
  }, [creditableReturns]);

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

  async function onCreateSalesCreditNote(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!cnReturnId) {
      onError(t('sales.creditNote.returnRequired'));
      return;
    }
    setBusyId('create-cn');
    try {
      const rate = Number(cnExchangeRate);
      const created = await salesCreditNoteApi.create({
        salesReturnId: cnReturnId,
        notes: cnNotes.trim() || undefined,
        currency: cnCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
      });
      onMessage(t('sales.creditNote.created', { number: created.number }));
      setCnNotes('');
      setCnCurrency('CNY');
      setCnExchangeRate('1');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesCreditNoteAction(
    doc: SalesCreditNoteDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesCreditNoteApi.delete(doc.id);
        onMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await salesCreditNoteApi.submit(doc.id);
        onMessage(
          t('sales.creditNote.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await salesCreditNoteApi.cancel(doc.id);
        onMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesCreditRefund(doc: SalesCreditNoteDto) {
    onError(null);
    onMessage(null);
    const amount = Number(cnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('sales.creditNote.refundAmountInvalid'));
      return;
    }
    setBusyId(`cn-pay-${doc.id}`);
    try {
      const bankAccountId = cnPayBanks[doc.id]?.trim() || undefined;
      const updated = await salesCreditNoteApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      onMessage(
        t('sales.creditNote.refunded', {
          number: updated.number,
          amount: formatMoney(amount),
          refunded: formatMoney(sumNoteUsage(updated.payments)),
          applied: formatMoney(sumNoteUsage(updated.applications)),
          paid: formatMoney(updated.paidAmount),
          total: formatMoney(updated.totalAmount),
          status: updated.status,
        }),
      );
      setCnRefundAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setCnPayBanks((prev) => {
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

  async function onApplySalesCreditNote(doc: SalesCreditNoteDto) {
    onError(null);
    onMessage(null);
    const salesInvoiceId = cnApplyInvoiceById[doc.id]?.trim() || '';
    const amount = Number(cnApplyAmounts[doc.id] ?? '');
    if (!salesInvoiceId) {
      onError(t('sales.creditNote.applyInvoiceRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      onError(t('sales.creditNote.applyAmountInvalid'));
      return;
    }
    const targetInvoice = openInvoices.find((inv) => inv.id === salesInvoiceId);
    if (requireSameSource) {
      if (!doc.salesOrderId || !targetInvoice?.salesOrderId) {
        onError(t('sales.creditNote.sourceOrderRequired'));
        return;
      }
      if (doc.salesOrderId !== targetInvoice.salesOrderId) {
        onError(t('sales.creditNote.sourceOrderMismatch'));
        return;
      }
    } else if (
      doc.salesOrderId &&
      targetInvoice?.salesOrderId &&
      doc.salesOrderId !== targetInvoice.salesOrderId
    ) {
      if (!window.confirm(t('sales.creditNote.sourceMismatchConfirm'))) return;
    }
    setBusyId(`cn-apply-${doc.id}`);
    try {
      const updated = await salesCreditNoteApi.apply(doc.id, {
        salesInvoiceId,
        amount,
      });
      onMessage(
        t('sales.creditNote.applied', {
          number: updated.number,
          amount: formatMoney(amount),
          refunded: formatMoney(sumNoteUsage(updated.payments)),
          applied: formatMoney(sumNoteUsage(updated.applications)),
          paid: formatMoney(updated.paidAmount),
          total: formatMoney(updated.totalAmount),
          status: updated.status,
        }),
      );
      setCnApplyAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setCnApplyInvoiceById((prev) => {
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

  async function onReverseSalesCreditApplication(doc: SalesCreditNoteDto, applicationId: string) {
    if (!window.confirm(t('finance.application.reverseConfirm'))) return;
    onError(null);
    onMessage(null);
    setBusyId(`cn-reverse-${applicationId}`);
    try {
      await salesCreditNoteApi.reverseApplication(doc.id, applicationId);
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
      <h2>{t('sales.creditNote.title')}</h2>
      <p className="status-msg mt-0">{t('sales.creditNote.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateSalesCreditNote}>
        <label>
          {t('sales.creditNote.returnLabel')}
          <NativeSelect
            name="cnReturnId"
            className="w-full"
            value={cnReturnId}
            onChange={(e) => setCnReturnId(e.target.value)}
            required
          >
            <NativeSelectOption value="">{t('sales.creditNote.selectReturn')}</NativeSelectOption>
            {creditableReturns.map((doc) => (
              <NativeSelectOption key={doc.id} value={doc.id}>
                {doc.number} · {doc.status}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('finance.fx.currency')}
          <Input
            value={cnCurrency}
            onChange={(e) => setCnCurrency(e.target.value.toUpperCase())}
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
            value={cnExchangeRate}
            onChange={(e) => setCnExchangeRate(e.target.value)}
          />
        </label>
        <label>
          {t('common.notes')}
          <Input
            name="cnNotes"
            value={cnNotes}
            onChange={(e) => setCnNotes(e.target.value)}
            placeholder={t('common.optional')}
          />
        </label>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-cn'}>
            {t('sales.creditNote.createDraft')}
          </Button>
        </div>
      </form>

      {creditNotes.length === 0 ? (
        <p className="status-msg">{t('sales.creditNote.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('sales.so.customer')}</TableHead>
              <TableHead>{t('sales.creditNote.colReturn')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('finance.fx.currency')}</TableHead>
              <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
              <TableHead className="num">{t('sales.creditNote.colAmount')}</TableHead>
              <TableHead className="num">{t('sales.creditNote.colRefunded')}</TableHead>
              <TableHead className="num">{t('sales.creditNote.colApplied')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {creditNotes.map((doc) => {
              const customer = customerMap.get(doc.customerId);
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
                (inv) => inv.id === cnApplyInvoiceById[doc.id],
              );
              const sourceMismatch = Boolean(
                doc.salesOrderId &&
                selectedInvoice?.salesOrderId &&
                doc.salesOrderId !== selectedInvoice.salesOrderId,
              );
              return (
                <TableRow key={doc.id}>
                  <TableCell className="mono">{doc.number}</TableCell>
                  <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                  <TableCell className="mono">
                    {returnNumberById.get(doc.salesReturnId) ?? doc.salesReturnId.slice(0, 8)}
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
                            onClick={() => void runSalesCreditNoteAction(doc, 'submit')}
                          >
                            {t('sales.creditNote.submit')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesCreditNoteAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesCreditNoteAction(doc, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : null}
                      {doc.status === 'PENDING_APPROVAL' ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runSalesCreditNoteAction(doc, 'cancel')}
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canRefund ? (
                        <>
                          <NativeSelect
                            className="max-w-44"
                            aria-label={t('sales.creditNote.applyInvoice')}
                            value={cnApplyInvoiceById[doc.id] ?? ''}
                            onChange={(e) =>
                              setCnApplyInvoiceById((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                          >
                            <NativeSelectOption value="">
                              {t('sales.creditNote.applyInvoicePlaceholder')}
                            </NativeSelectOption>
                            {openInvoices
                              .filter(
                                (inv) =>
                                  inv.customerId === doc.customerId &&
                                  (inv.currency ?? 'CNY') === (doc.currency ?? 'CNY') &&
                                  (!requireSameSource ||
                                    Boolean(
                                      doc.salesOrderId &&
                                        inv.salesOrderId &&
                                        doc.salesOrderId === inv.salesOrderId,
                                    )),
                              )
                              .map((inv) => (
                                <NativeSelectOption key={inv.id} value={inv.id}>
                                  {inv.number} ·{' '}
                                  {formatMoney(Number(inv.totalAmount) - Number(inv.paidAmount))}
                                  {!requireSameSource &&
                                  doc.salesOrderId &&
                                  inv.salesOrderId &&
                                  doc.salesOrderId !== inv.salesOrderId
                                    ? ` · ${t('sales.creditNote.sourceMismatchShort')}`
                                    : ''}
                                </NativeSelectOption>
                              ))}
                          </NativeSelect>
                          {requireSameSource && !doc.salesOrderId ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('sales.creditNote.sourceMismatchHintLockedMissing')}
                            </span>
                          ) : null}
                          {requireSameSource && doc.salesOrderId ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('sales.creditNote.sourceMismatchHintLocked')}
                            </span>
                          ) : null}
                          {!requireSameSource && sourceMismatch ? (
                            <span className="status-msg m-0 w-full text-xs">
                              {t('sales.creditNote.sourceMismatchHint')}
                            </span>
                          ) : null}
                          <Input
                            name="cnApplyAmounts"
                            className="max-w-28"
                            value={cnApplyAmounts[doc.id] ?? String(openBalance || '')}
                            onChange={(e) =>
                              setCnApplyAmounts((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                            placeholder={t('sales.creditNote.applyAmountPlaceholder')}
                          />
                          <Button
                            disabled={busyId === `cn-apply-${doc.id}`}
                            onClick={() => void onApplySalesCreditNote(doc)}
                          >
                            {t('sales.creditNote.apply')}
                          </Button>
                          <Input
                            name="cnRefundAmounts"
                            className="max-w-28"
                            value={cnRefundAmounts[doc.id] ?? String(openBalance || '')}
                            onChange={(e) =>
                              setCnRefundAmounts((prev) => ({
                                ...prev,
                                [doc.id]: e.target.value,
                              }))
                            }
                            placeholder={t('sales.creditNote.refundPlaceholder')}
                          />
                          <NativeSelect
                            className="max-w-40"
                            aria-label={t('sales.invoice.payBank')}
                            value={cnPayBanks[doc.id] ?? ''}
                            onChange={(e) =>
                              setCnPayBanks((prev) => ({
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
                            disabled={busyId === `cn-pay-${doc.id}`}
                            onClick={() => void onRecordSalesCreditRefund(doc)}
                          >
                            {t('sales.creditNote.refund')}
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
                                  id: application.salesInvoiceId.slice(0, 8),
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
                                  disabled={busyId === `cn-reverse-${application.id}`}
                                  onClick={() =>
                                    void onReverseSalesCreditApplication(doc, application.id)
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
        page={creditNotesPage}
        totalPages={creditNotesMeta?.totalPages ?? 1}
        total={creditNotesMeta?.total ?? creditNotes.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />
    </div>
  );
}
