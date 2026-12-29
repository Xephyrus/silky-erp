'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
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
import { PurchaseInvoiceStatus, SalesInvoiceStatus } from '@silky/common';
import type {
  BankAccountDto,
  CustomerAdvanceDto,
  CustomerDto,
  PageMeta,
  PurchaseOrderDto,
  PurchaseInvoiceDto,
  SalesOrderDto,
  SalesInvoiceDto,
  VendorAdvanceDto,
  VendorDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { StatusBanner } from '../../components/status-banner';
import {
  bankAccountApi,
  customerAdvanceApi,
  purchaseApi,
  purchaseInvoiceApi,
  salesApi,
  salesInvoiceApi,
  vendorAdvanceApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

function openAdvanceAmount(row: { amount: number; appliedAmount: number }): number {
  return (
    Math.round((Number(row.amount) - Number(row.appliedAmount) + Number.EPSILON) * 10000) / 10000
  );
}

export function FinanceAdvanceSection() {
  const t = useT();
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrderDto[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDto[]>([]);
  const [customerAdvances, setCustomerAdvances] = useState<CustomerAdvanceDto[]>([]);
  const [vendorAdvances, setVendorAdvances] = useState<VendorAdvanceDto[]>([]);
  const [customerMeta, setCustomerMeta] = useState<PageMeta | null>(null);
  const [vendorMeta, setVendorMeta] = useState<PageMeta | null>(null);
  const [customerPage, setCustomerPage] = useState(1);
  const [vendorPage, setVendorPage] = useState(1);
  const [openSalesInvoices, setOpenSalesInvoices] = useState<SalesInvoiceDto[]>([]);
  const [openPurchaseInvoices, setOpenPurchaseInvoices] = useState<PurchaseInvoiceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [custCustomerId, setCustCustomerId] = useState('');
  const [custOrderId, setCustOrderId] = useState('');
  const [custAmount, setCustAmount] = useState('');
  const [custCurrency, setCustCurrency] = useState('CNY');
  const [custExchangeRate, setCustExchangeRate] = useState('1');
  const [custBankId, setCustBankId] = useState('');
  const [custNotes, setCustNotes] = useState('');

  const [vendVendorId, setVendVendorId] = useState('');
  const [vendOrderId, setVendOrderId] = useState('');
  const [vendAmount, setVendAmount] = useState('');
  const [vendCurrency, setVendCurrency] = useState('CNY');
  const [vendExchangeRate, setVendExchangeRate] = useState('1');
  const [vendBankId, setVendBankId] = useState('');
  const [vendNotes, setVendNotes] = useState('');

  const [applyInvoiceByAdvance, setApplyInvoiceByAdvance] = useState<Record<string, string>>({});
  const [applyAmountByAdvance, setApplyAmountByAdvance] = useState<Record<string, string>>({});

  const customerMap = useMemo(() => new Map(customers.map((row) => [row.id, row])), [customers]);
  const vendorMap = useMemo(() => new Map(vendors.map((row) => [row.id, row])), [vendors]);
  const salesOrderMap = useMemo(
    () => new Map(salesOrders.map((row) => [row.id, row])),
    [salesOrders],
  );
  const purchaseOrderMap = useMemo(
    () => new Map(purchaseOrders.map((row) => [row.id, row])),
    [purchaseOrders],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextCustomers,
        nextVendors,
        nextBanks,
        nextSalesOrders,
        nextPurchaseOrders,
        nextCustAdv,
        nextVendAdv,
        nextSi,
        nextPi,
      ] = await Promise.all([
        salesApi.listCustomers({ pageSize: 100 }),
        purchaseApi.listVendors({ pageSize: 100 }),
        bankAccountApi.list({ pageSize: 100 }),
        salesApi
          .listOrders({ pageSize: 100 })
          .catch(() => ({ items: [] as SalesOrderDto[], meta: null as PageMeta | null })),
        purchaseApi
          .listOrders({ pageSize: 100 })
          .catch(() => ({ items: [] as PurchaseOrderDto[], meta: null as PageMeta | null })),
        customerAdvanceApi.list({ page: customerPage, pageSize: 20 }),
        vendorAdvanceApi.list({ page: vendorPage, pageSize: 20 }),
        salesInvoiceApi.list({
          pageSize: 100,
          status: SalesInvoiceStatus.ISSUED,
        }),
        purchaseInvoiceApi.list({
          pageSize: 100,
          status: PurchaseInvoiceStatus.ISSUED,
        }),
      ]);
      const [partialSi, partialPi] = await Promise.all([
        salesInvoiceApi.list({
          pageSize: 100,
          status: SalesInvoiceStatus.PARTIALLY_PAID,
        }),
        purchaseInvoiceApi.list({
          pageSize: 100,
          status: PurchaseInvoiceStatus.PARTIALLY_PAID,
        }),
      ]);
      setCustomers(nextCustomers.items);
      setVendors(nextVendors.items);
      setBankAccounts(nextBanks.items);
      setSalesOrders(nextSalesOrders.items);
      setPurchaseOrders(nextPurchaseOrders.items);
      setCustomerAdvances(nextCustAdv.items);
      setCustomerMeta(nextCustAdv.meta);
      setVendorAdvances(nextVendAdv.items);
      setVendorMeta(nextVendAdv.meta);
      setOpenSalesInvoices([...nextSi.items, ...partialSi.items]);
      setOpenPurchaseInvoices([...nextPi.items, ...partialPi.items]);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setPageBusy(null);
    }
  }, [customerPage, vendorPage, t]);

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!hasLoaded) return;
    void refresh();
  }, [customerPage, vendorPage]); // eslint-disable-line react-hooks/exhaustive-deps -- page-only reload

  async function onCreateCustomerAdvance(event: SubmitEvent) {
    event.preventDefault();
    const amount = Number(custAmount);
    const rateRaw = custExchangeRate.trim();
    const rate = rateRaw ? Number(rateRaw) : undefined;
    if (!custCustomerId) {
      setError(t('finance.advance.customerRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.advance.amountInvalid'));
      return;
    }
    setBusyId('create-cust-adv');
    setError(null);
    setMessage(null);
    try {
      const created = await customerAdvanceApi.create({
        customerId: custCustomerId,
        salesOrderId: custOrderId || undefined,
        amount,
        currency: custCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
        notes: custNotes.trim() || undefined,
        bankAccountId: custBankId || undefined,
      });
      setMessage(
        t('finance.advance.created', {
          number: created.number,
          amount: formatMoney(created.amount),
        }),
      );
      setCustAmount('');
      setCustNotes('');
      setCustOrderId('');
      setCustCurrency('CNY');
      setCustExchangeRate('1');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateVendorAdvance(event: SubmitEvent) {
    event.preventDefault();
    const amount = Number(vendAmount);
    const rateRaw = vendExchangeRate.trim();
    const rate = rateRaw ? Number(rateRaw) : undefined;
    if (!vendVendorId) {
      setError(t('finance.advance.vendorRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.advance.amountInvalid'));
      return;
    }
    setBusyId('create-vend-adv');
    setError(null);
    setMessage(null);
    try {
      const created = await vendorAdvanceApi.create({
        vendorId: vendVendorId,
        purchaseOrderId: vendOrderId || undefined,
        amount,
        currency: vendCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
        notes: vendNotes.trim() || undefined,
        bankAccountId: vendBankId || undefined,
      });
      setMessage(
        t('finance.advance.created', {
          number: created.number,
          amount: formatMoney(created.amount),
        }),
      );
      setVendAmount('');
      setVendNotes('');
      setVendOrderId('');
      setVendCurrency('CNY');
      setVendExchangeRate('1');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onApplyCustomer(advance: CustomerAdvanceDto) {
    const salesInvoiceId = applyInvoiceByAdvance[advance.id] ?? '';
    const amount = Number(applyAmountByAdvance[advance.id] ?? '');
    if (!salesInvoiceId) {
      setError(t('finance.advance.invoiceRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.advance.amountInvalid'));
      return;
    }
    setBusyId(`apply-cust-${advance.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await customerAdvanceApi.apply(advance.id, {
        salesInvoiceId,
        amount,
      });
      setMessage(
        t('finance.advance.applied', {
          number: updated.number,
          amount: formatMoney(amount),
        }),
      );
      setApplyAmountByAdvance((prev) => {
        const next = { ...prev };
        delete next[advance.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onApplyVendor(advance: VendorAdvanceDto) {
    const purchaseInvoiceId = applyInvoiceByAdvance[advance.id] ?? '';
    const amount = Number(applyAmountByAdvance[advance.id] ?? '');
    if (!purchaseInvoiceId) {
      setError(t('finance.advance.invoiceRequired'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.advance.amountInvalid'));
      return;
    }
    setBusyId(`apply-vend-${advance.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await vendorAdvanceApi.apply(advance.id, {
        purchaseInvoiceId,
        amount,
      });
      setMessage(
        t('finance.advance.applied', {
          number: updated.number,
          amount: formatMoney(amount),
        }),
      );
      setApplyAmountByAdvance((prev) => {
        const next = { ...prev };
        delete next[advance.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCancelCustomer(advance: CustomerAdvanceDto) {
    setBusyId(`cancel-cust-${advance.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await customerAdvanceApi.cancel(advance.id);
      setMessage(t('finance.advance.cancelled', { number: updated.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCancelVendor(advance: VendorAdvanceDto) {
    setBusyId(`cancel-vend-${advance.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await vendorAdvanceApi.cancel(advance.id);
      setMessage(t('finance.advance.cancelled', { number: updated.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseCustomerApplication(advance: CustomerAdvanceDto, applicationId: string) {
    if (!window.confirm(t('finance.application.reverseConfirm'))) return;
    setBusyId(`reverse-cust-${applicationId}`);
    setError(null);
    setMessage(null);
    try {
      await customerAdvanceApi.reverseApplication(advance.id, applicationId);
      setMessage(t('finance.application.reversedSuccess'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseVendorApplication(advance: VendorAdvanceDto, applicationId: string) {
    if (!window.confirm(t('finance.application.reverseConfirm'))) return;
    setBusyId(`reverse-vend-${applicationId}`);
    setError(null);
    setMessage(null);
    try {
      await vendorAdvanceApi.reverseApplication(advance.id, applicationId);
      setMessage(t('finance.application.reversedSuccess'));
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

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>{t('finance.advance.customerTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="status-msg mt-0">{t('finance.advance.customerLede')}</p>
          <form className="form-grid mb-4" onSubmit={onCreateCustomerAdvance}>
            <label>
              {t('finance.advance.selectCustomer')}
              <NativeSelect
                className="w-full"
                value={custCustomerId}
                onChange={(e) => {
                  setCustCustomerId(e.target.value);
                  setCustOrderId('');
                }}
                required
              >
                <NativeSelectOption value="">
                  {t('finance.advance.selectCustomer')}
                </NativeSelectOption>
                {customers.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('sales.tab.orders')}
              <NativeSelect
                className="w-full"
                value={custOrderId}
                onChange={(e) => setCustOrderId(e.target.value)}
              >
                <NativeSelectOption value="">{t('common.optional')}</NativeSelectOption>
                {salesOrders
                  .filter((row) => row.customerId === custCustomerId)
                  .map((row) => (
                    <NativeSelectOption key={row.id} value={row.id}>
                      {row.number} · {row.status}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </label>
            <label>
              {t('finance.advance.amount')}
              <Input
                type="number"
                min="0"
                step="any"
                value={custAmount}
                onChange={(e) => setCustAmount(e.target.value)}
                required
              />
            </label>
            <label>
              {t('finance.fx.currency')}
              <Input
                value={custCurrency}
                onChange={(e) => setCustCurrency(e.target.value.toUpperCase())}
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
                value={custExchangeRate}
                onChange={(e) => setCustExchangeRate(e.target.value)}
              />
            </label>
            <label>
              {t('finance.openDocs.colPay')}
              <NativeSelect
                className="w-full"
                value={custBankId}
                onChange={(e) => setCustBankId(e.target.value)}
              >
                <NativeSelectOption value="">1001</NativeSelectOption>
                {bankAccounts.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.notes')}
              <Input
                value={custNotes}
                onChange={(e) => setCustNotes(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <Button type="submit" disabled={busyId === 'create-cust-adv'}>
              {busyId === 'create-cust-adv' ? '…' : t('finance.advance.create')}
            </Button>
          </form>

          {customerAdvances.length === 0 ? (
            <p className="status-msg">{t('finance.advance.empty')}</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('inventory.docNumber')}</TableHead>
                    <TableHead>{t('sales.customers.title')}</TableHead>
                    <TableHead>{t('sales.tab.orders')}</TableHead>
                    <TableHead>{t('finance.fx.currency')}</TableHead>
                    <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead className="num">{t('finance.advance.amount')}</TableHead>
                    <TableHead className="num">{t('finance.advance.colApplied')}</TableHead>
                    <TableHead className="num">{t('finance.advance.colOpen')}</TableHead>
                    <TableHead>{t('finance.advance.apply')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customerAdvances.map((row) => {
                    const open = openAdvanceAmount(row);
                    const canApply = row.status === 'POSTED' || row.status === 'PARTIALLY_APPLIED';
                    const invoicesForCustomer = openSalesInvoices.filter(
                      (inv) => inv.customerId === row.customerId,
                    );
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="mono">{row.number}</TableCell>
                        <TableCell>
                          {customerMap.get(row.customerId)?.code ?? row.customerId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="mono">
                          {row.salesOrderId
                            ? (salesOrderMap.get(row.salesOrderId)?.number ?? row.salesOrderId)
                            : '—'}
                        </TableCell>
                        <TableCell className="mono">{row.currency}</TableCell>
                        <TableCell className="num">{formatMoney(row.exchangeRate)}</TableCell>
                        <TableCell>
                          <StatusBadge status={row.status} />
                        </TableCell>
                        <TableCell className="num">{formatMoney(row.amount)}</TableCell>
                        <TableCell className="num">{formatMoney(row.appliedAmount)}</TableCell>
                        <TableCell className="num">{formatMoney(open)}</TableCell>
                        <TableCell>
                          <div className="grid gap-2">
                            {canApply ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <NativeSelect
                                  value={applyInvoiceByAdvance[row.id] ?? ''}
                                  onChange={(e) =>
                                    setApplyInvoiceByAdvance((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                >
                                  <NativeSelectOption value="">
                                    {t('finance.advance.selectInvoice')}
                                  </NativeSelectOption>
                                  {invoicesForCustomer.map((inv) => (
                                    <NativeSelectOption key={inv.id} value={inv.id}>
                                      {inv.number} ·{' '}
                                      {formatMoney(
                                        Number(inv.totalAmount) - Number(inv.paidAmount),
                                      )}
                                    </NativeSelectOption>
                                  ))}
                                </NativeSelect>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  className="w-28"
                                  value={applyAmountByAdvance[row.id] ?? ''}
                                  onChange={(e) =>
                                    setApplyAmountByAdvance((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={formatMoney(open)}
                                />
                                <Button
                                  type="button"
                                  disabled={busyId === `apply-cust-${row.id}`}
                                  onClick={() => void onApplyCustomer(row)}
                                >
                                  {busyId === `apply-cust-${row.id}`
                                    ? '…'
                                    : t('finance.advance.apply')}
                                </Button>
                                {row.status === 'POSTED' ? (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={busyId === `cancel-cust-${row.id}`}
                                    onClick={() => void onCancelCustomer(row)}
                                  >
                                    {busyId === `cancel-cust-${row.id}` ? '…' : t('common.cancel')}
                                  </Button>
                                ) : null}
                              </div>
                            ) : (
                              <StatusBadge status={row.status} />
                            )}
                            {(row.applications ?? []).length > 0 ? (
                              <div className="grid gap-1">
                                {row.applications.map((application) => (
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
                                        disabled={busyId === `reverse-cust-${application.id}`}
                                        onClick={() =>
                                          void onReverseCustomerApplication(row, application.id)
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
              {customerMeta ? (
                <Pager
                  page={customerMeta.page}
                  totalPages={customerMeta.totalPages}
                  total={customerMeta.total}
                  busy={pageBusy === 'cust-adv'}
                  onChange={(page) => {
                    setPageBusy('cust-adv');
                    setCustomerPage(page);
                  }}
                />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('finance.advance.vendorTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="status-msg mt-0">{t('finance.advance.vendorLede')}</p>
          <form className="form-grid mb-4" onSubmit={onCreateVendorAdvance}>
            <label>
              {t('finance.advance.selectVendor')}
              <NativeSelect
                className="w-full"
                value={vendVendorId}
                onChange={(e) => {
                  setVendVendorId(e.target.value);
                  setVendOrderId('');
                }}
                required
              >
                <NativeSelectOption value="">
                  {t('finance.advance.selectVendor')}
                </NativeSelectOption>
                {vendors.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('purchase.tab.orders')}
              <NativeSelect
                className="w-full"
                value={vendOrderId}
                onChange={(e) => setVendOrderId(e.target.value)}
              >
                <NativeSelectOption value="">{t('common.optional')}</NativeSelectOption>
                {purchaseOrders
                  .filter((row) => row.vendorId === vendVendorId)
                  .map((row) => (
                    <NativeSelectOption key={row.id} value={row.id}>
                      {row.number} · {row.status}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </label>
            <label>
              {t('finance.advance.amount')}
              <Input
                type="number"
                min="0"
                step="any"
                value={vendAmount}
                onChange={(e) => setVendAmount(e.target.value)}
                required
              />
            </label>
            <label>
              {t('finance.fx.currency')}
              <Input
                value={vendCurrency}
                onChange={(e) => setVendCurrency(e.target.value.toUpperCase())}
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
                value={vendExchangeRate}
                onChange={(e) => setVendExchangeRate(e.target.value)}
              />
            </label>
            <label>
              {t('finance.openDocs.colPay')}
              <NativeSelect
                className="w-full"
                value={vendBankId}
                onChange={(e) => setVendBankId(e.target.value)}
              >
                <NativeSelectOption value="">1001</NativeSelectOption>
                {bankAccounts.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.notes')}
              <Input
                value={vendNotes}
                onChange={(e) => setVendNotes(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <Button type="submit" disabled={busyId === 'create-vend-adv'}>
              {busyId === 'create-vend-adv' ? '…' : t('finance.advance.createVendor')}
            </Button>
          </form>

          {vendorAdvances.length === 0 ? (
            <p className="status-msg">{t('finance.advance.empty')}</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('inventory.docNumber')}</TableHead>
                    <TableHead>{t('purchase.vendors.title')}</TableHead>
                    <TableHead>{t('purchase.tab.orders')}</TableHead>
                    <TableHead>{t('finance.fx.currency')}</TableHead>
                    <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead className="num">{t('finance.advance.amount')}</TableHead>
                    <TableHead className="num">{t('finance.advance.colApplied')}</TableHead>
                    <TableHead className="num">{t('finance.advance.colOpen')}</TableHead>
                    <TableHead>{t('finance.advance.apply')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vendorAdvances.map((row) => {
                    const open = openAdvanceAmount(row);
                    const canApply = row.status === 'POSTED' || row.status === 'PARTIALLY_APPLIED';
                    const billsForVendor = openPurchaseInvoices.filter(
                      (inv) => inv.vendorId === row.vendorId,
                    );
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="mono">{row.number}</TableCell>
                        <TableCell>
                          {vendorMap.get(row.vendorId)?.code ?? row.vendorId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="mono">
                          {row.purchaseOrderId
                            ? (purchaseOrderMap.get(row.purchaseOrderId)?.number ??
                              row.purchaseOrderId)
                            : '—'}
                        </TableCell>
                        <TableCell className="mono">{row.currency}</TableCell>
                        <TableCell className="num">{formatMoney(row.exchangeRate)}</TableCell>
                        <TableCell>
                          <StatusBadge status={row.status} />
                        </TableCell>
                        <TableCell className="num">{formatMoney(row.amount)}</TableCell>
                        <TableCell className="num">{formatMoney(row.appliedAmount)}</TableCell>
                        <TableCell className="num">{formatMoney(open)}</TableCell>
                        <TableCell>
                          <div className="grid gap-2">
                            {canApply ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <NativeSelect
                                  value={applyInvoiceByAdvance[row.id] ?? ''}
                                  onChange={(e) =>
                                    setApplyInvoiceByAdvance((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                >
                                  <NativeSelectOption value="">
                                    {t('finance.advance.selectBill')}
                                  </NativeSelectOption>
                                  {billsForVendor.map((inv) => (
                                    <NativeSelectOption key={inv.id} value={inv.id}>
                                      {inv.number} ·{' '}
                                      {formatMoney(
                                        Number(inv.totalAmount) - Number(inv.paidAmount),
                                      )}
                                    </NativeSelectOption>
                                  ))}
                                </NativeSelect>
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  className="w-28"
                                  value={applyAmountByAdvance[row.id] ?? ''}
                                  onChange={(e) =>
                                    setApplyAmountByAdvance((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={formatMoney(open)}
                                />
                                <Button
                                  type="button"
                                  disabled={busyId === `apply-vend-${row.id}`}
                                  onClick={() => void onApplyVendor(row)}
                                >
                                  {busyId === `apply-vend-${row.id}`
                                    ? '…'
                                    : t('finance.advance.apply')}
                                </Button>
                                {row.status === 'POSTED' ? (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={busyId === `cancel-vend-${row.id}`}
                                    onClick={() => void onCancelVendor(row)}
                                  >
                                    {busyId === `cancel-vend-${row.id}` ? '…' : t('common.cancel')}
                                  </Button>
                                ) : null}
                              </div>
                            ) : (
                              <StatusBadge status={row.status} />
                            )}
                            {(row.applications ?? []).length > 0 ? (
                              <div className="grid gap-1">
                                {row.applications.map((application) => (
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
                                        disabled={busyId === `reverse-vend-${application.id}`}
                                        onClick={() =>
                                          void onReverseVendorApplication(row, application.id)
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
              {vendorMeta ? (
                <Pager
                  page={vendorMeta.page}
                  totalPages={vendorMeta.totalPages}
                  total={vendorMeta.total}
                  busy={pageBusy === 'vend-adv'}
                  onChange={(page) => {
                    setPageBusy('vend-adv');
                    setVendorPage(page);
                  }}
                />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
