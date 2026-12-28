'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BankAccountDto,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  PurchaseReturnDto,
  TaxRateDto,
  VendorDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import {
  bankAccountApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  purchaseReturnApi,
  taxRateApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { PurchaseDebitNotesPanel } from './purchase-debit-notes-panel';
import { PurchaseInvoicesPanel } from './purchase-invoices-panel';

export function PurchaseBillingSection() {
  const t = useT();
  const [liveVendors, setLiveVendors] = useState<VendorDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [returns, setReturns] = useState<PurchaseReturnDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [invoices, setInvoices] = useState<PurchaseInvoiceDto[]>([]);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesMeta, setInvoicesMeta] = useState<PageMeta | null>(null);
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);

  const [debitNotes, setDebitNotes] = useState<PurchaseDebitNoteDto[]>([]);
  const [debitNotesPage, setDebitNotesPage] = useState(1);
  const [debitNotesMeta, setDebitNotesMeta] = useState<PageMeta | null>(null);

  const vendorMap = useMemo(
    () => new Map(liveVendors.map((vendor) => [vendor.id, vendor])),
    [liveVendors],
  );
  const billablePos = useMemo(
    () =>
      orders.filter(
        (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
      ),
    [orders],
  );
  const debitableReturns = useMemo(
    () =>
      returns.filter(
        (doc) => doc.status === 'RETURNED' || doc.status === 'PARTIALLY_RETURNED',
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
        liveVendorPage,
        pagedOrders,
        pagedReturns,
        nextTaxRates,
        nextBanks,
        pagedInvoices,
        pagedDebitNotes,
      ] = await Promise.all([
        purchaseApi.listVendors({ page: 1, pageSize: 100 }),
        purchaseApi.listOrders({ page: 1, pageSize: 100 }),
        purchaseReturnApi.list({ page: 1, pageSize: 100 }),
        taxRateApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        bankAccountApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as BankAccountDto[]),
        purchaseInvoiceApi.list({ page: 1, pageSize: 20 }),
        purchaseDebitNoteApi.list({ page: 1, pageSize: 20 }),
      ]);

      setLiveVendors(liveVendorPage.items);
      setOrders(pagedOrders.items);
      setReturns(pagedReturns.items);
      setTaxRates(nextTaxRates);
      setBankAccounts(nextBanks.filter((row) => row.isActive));
      setInvoices(pagedInvoices.items);
      setInvoicesPage(1);
      setInvoicesMeta(pagedInvoices.meta);
      setDebitNotes(pagedDebitNotes.items);
      setDebitNotesPage(1);
      setDebitNotesMeta(pagedDebitNotes.meta);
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
      const paged = await purchaseInvoiceApi.list({ page, pageSize: 20 });
      setInvoices(paged.items);
      setInvoicesPage(page);
      setInvoicesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadDebitNotesPage(page: number) {
    setPageBusy('debitNotes');
    setError(null);
    try {
      const paged = await purchaseDebitNoteApi.list({ page, pageSize: 20 });
      setDebitNotes(paged.items);
      setDebitNotesPage(page);
      setDebitNotesMeta(paged.meta);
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

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('purchase.loading')} />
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

      <PurchaseInvoicesPanel
        invoices={invoices}
        invoicesPage={invoicesPage}
        invoicesMeta={invoicesMeta}
        pageBusy={pageBusy === 'invoices'}
        billablePos={billablePos}
        taxRates={taxRates}
        bankAccounts={bankAccounts}
        vendorMap={vendorMap}
        orderNumberById={orderNumberById}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadInvoicesPage(page)}
      />

      <PurchaseDebitNotesPanel
        debitNotes={debitNotes}
        debitNotesPage={debitNotesPage}
        debitNotesMeta={debitNotesMeta}
        pageBusy={pageBusy === 'debitNotes'}
        debitableReturns={debitableReturns}
        openInvoices={invoices.filter(
          (inv) =>
            (inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID') &&
            Number(inv.totalAmount) - Number(inv.paidAmount) > 1e-9,
        )}
        bankAccounts={bankAccounts}
        vendorMap={vendorMap}
        returnNumberById={returnNumberById}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadDebitNotesPage(page)}
      />
    </>
  );
}
