'use client';

import {
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Button,
} from '@silky/ui';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import type {
  BankAccountDto,
  CustomerDto,
  PageMeta,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesOrderDto,
  SalesReturnDto,
  TaxRateDto,
} from '@silky/contracts';
import {
  bankAccountApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
  salesReturnApi,
  taxRateApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

/** Collapse IEEE float display noise at 4dp. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

export function SalesBillingSection() {
  const t = useT();
  const [liveCustomers, setLiveCustomers] = useState<CustomerDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [returns, setReturns] = useState<SalesReturnDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesMeta, setInvoicesMeta] = useState<PageMeta | null>(null);
  const [invSoId, setInvSoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [invCurrency, setInvCurrency] = useState('CNY');
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});

  const [creditNotes, setCreditNotes] = useState<SalesCreditNoteDto[]>([]);
  const [creditNotesPage, setCreditNotesPage] = useState(1);
  const [creditNotesMeta, setCreditNotesMeta] = useState<PageMeta | null>(null);
  const [cnReturnId, setCnReturnId] = useState('');
  const [cnNotes, setCnNotes] = useState('');
  const [cnCurrency, setCnCurrency] = useState('CNY');
  const [cnExchangeRate, setCnExchangeRate] = useState('1');
  const [cnRefundAmounts, setCnRefundAmounts] = useState<Record<string, string>>({});
  const [cnPayBanks, setCnPayBanks] = useState<Record<string, string>>({});

  const customerMap = useMemo(
    () => new Map(liveCustomers.map((customer) => [customer.id, customer])),
    [liveCustomers],
  );
  const invoiceableSos = useMemo(
    () =>
      orders.filter(
        (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
      ),
    [orders],
  );
  const creditableReturns = useMemo(
    () =>
      returns.filter(
        (doc) => doc.status === 'RECEIVED' || doc.status === 'PARTIALLY_RECEIVED',
      ),
    [returns],
  );
  const orderNumberById = useMemo(
    () => new Map(orders.map((order) => [order.id, order.number])),
    [orders],
  );
  const returnNumberById = useMemo(
    () => new Map(returns.map((doc) => [doc.id, doc.number])),
    [returns],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        liveCustomerPage,
        pagedOrders,
        pagedReturns,
        nextTaxRates,
        nextBanks,
        pagedInvoices,
        pagedCreditNotes,
      ] = await Promise.all([
        salesApi.listCustomers({ page: 1, pageSize: 100 }),
        salesApi.listOrders({ page: 1, pageSize: 100 }),
        salesReturnApi.list({ page: 1, pageSize: 100 }),
        taxRateApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        bankAccountApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as BankAccountDto[]),
        salesInvoiceApi.list({ page: 1, pageSize: 20 }),
        salesCreditNoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setLiveCustomers(liveCustomerPage.items);
      setOrders(pagedOrders.items);
      setReturns(pagedReturns.items);
      setTaxRates(nextTaxRates);
      setBankAccounts(nextBanks.filter((row) => row.isActive));
      setInvTaxRateId(
        (value) =>
          value ||
          nextTaxRates.find((rate) => rate.isDefault && rate.isActive)?.id ||
          nextTaxRates.find((rate) => rate.isActive)?.id ||
          '',
      );
      setInvoices(pagedInvoices.items);
      setInvoicesPage(1);
      setInvoicesMeta(pagedInvoices.meta);
      setCreditNotes(pagedCreditNotes.items);
      setCreditNotesPage(1);
      setCreditNotesMeta(pagedCreditNotes.meta);
      const firstBillable = pagedOrders.items.find(
        (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
      );
      const firstCreditable = pagedReturns.items.find(
        (doc) => doc.status === 'RECEIVED' || doc.status === 'PARTIALLY_RECEIVED',
      );
      setInvSoId((value) => value || firstBillable?.id || '');
      setCnReturnId((value) => value || firstCreditable?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadInvoicesPage(page: number) {
    setPageBusy('invoices');
    setError(null);
    try {
      const paged = await salesInvoiceApi.list({ page, pageSize: 20 });
      setInvoices(paged.items);
      setInvoicesPage(page);
      setInvoicesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadCreditNotesPage(page: number) {
    setPageBusy('creditNotes');
    setError(null);
    try {
      const paged = await salesCreditNoteApi.list({ page, pageSize: 20 });
      setCreditNotes(paged.items);
      setCreditNotesPage(page);
      setCreditNotesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  async function onCreateSalesInvoice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!invSoId) {
      setError(t('sales.invoice.soRequired'));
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
      });
      setMessage(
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
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesInvoiceAction(
    doc: SalesInvoiceDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesInvoiceApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await salesInvoiceApi.submit(doc.id);
        setMessage(
          t('sales.invoice.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await salesInvoiceApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesPayment(doc: SalesInvoiceDto) {
    setError(null);
    setMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('sales.invoice.payAmountInvalid'));
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const bankAccountId = payBanks[doc.id]?.trim() || undefined;
      const updated = await salesInvoiceApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      setMessage(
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
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateSalesCreditNote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!cnReturnId) {
      setError(t('sales.creditNote.returnRequired'));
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
      setMessage(t('sales.creditNote.created', { number: created.number }));
      setCnNotes('');
      setCnCurrency('CNY');
      setCnExchangeRate('1');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesCreditNoteAction(
    doc: SalesCreditNoteDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesCreditNoteApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await salesCreditNoteApi.submit(doc.id);
        setMessage(
          t('sales.creditNote.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await salesCreditNoteApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesCreditRefund(doc: SalesCreditNoteDto) {
    setError(null);
    setMessage(null);
    const amount = Number(cnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('sales.creditNote.refundAmountInvalid'));
      return;
    }
    setBusyId(`cn-pay-${doc.id}`);
    try {
      const bankAccountId = cnPayBanks[doc.id]?.trim() || undefined;
      const updated = await salesCreditNoteApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      setMessage(
        t('sales.creditNote.refunded', {
          number: updated.number,
          amount,
          paid: updated.paidAmount,
          total: updated.totalAmount,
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
        <StatusBanner error={error} message={message} loading={t('sales.loading')} />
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
        <h2>{t('sales.invoice.title')}</h2>
        <p className="status-msg mt-0">
          {t('sales.invoice.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesInvoice}>
          <label>
            {t('sales.invoice.soLabel')}
            <NativeSelect name="invSoId" className="w-full"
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
              name="invTaxRateId" className="w-full"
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
            <Input name="invNotes"
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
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
                const canPay =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Math.round(
                    (Number(doc.totalAmount) -
                      Number(doc.paidAmount) +
                      Number.EPSILON) *
                      10000,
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
                            <Input name="payAmounts" className="max-w-28"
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
          busy={pageBusy === 'invoices'}
          onChange={(page) => void loadInvoicesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('sales.creditNote.title')}</h2>
        <p className="status-msg mt-0">
          {t('sales.creditNote.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesCreditNote}>
          <label>
            {t('sales.creditNote.returnLabel')}
            <NativeSelect name="cnReturnId" className="w-full"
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
            <Input name="cnNotes"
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
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creditNotes.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const canRefund =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Math.round(
                    (Number(doc.totalAmount) -
                      Number(doc.paidAmount) +
                      Number.EPSILON) *
                      10000,
                  ) / 10000,
                );
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                    <TableCell className="mono">
                      {returnNumberById.get(doc.salesReturnId) ??
                        doc.salesReturnId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell className="mono">{doc.currency}</TableCell>
                    <TableCell className="num">{formatMoney(doc.exchangeRate)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.totalAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.paidAmount)}</TableCell>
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
                            <Input name="cnRefundAmounts" className="max-w-28"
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
          busy={pageBusy === 'creditNotes'}
          onChange={(page) => void loadCreditNotesPage(page)}
        />
      </div>
    </>
  );
}
