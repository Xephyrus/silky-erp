'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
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
import { SalesCreditNotesPanel } from './sales-credit-notes-panel';
import { SalesInvoicesPanel } from './sales-invoices-panel';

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
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesMeta, setInvoicesMeta] = useState<PageMeta | null>(null);
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);

  const [creditNotes, setCreditNotes] = useState<SalesCreditNoteDto[]>([]);
  const [creditNotesPage, setCreditNotesPage] = useState(1);
  const [creditNotesMeta, setCreditNotesMeta] = useState<PageMeta | null>(null);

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
      setInvoices(pagedInvoices.items);
      setInvoicesPage(1);
      setInvoicesMeta(pagedInvoices.meta);
      setCreditNotes(pagedCreditNotes.items);
      setCreditNotesPage(1);
      setCreditNotesMeta(pagedCreditNotes.meta);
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

      <SalesInvoicesPanel
        invoices={invoices}
        invoicesPage={invoicesPage}
        invoicesMeta={invoicesMeta}
        pageBusy={pageBusy === 'invoices'}
        invoiceableSos={invoiceableSos}
        taxRates={taxRates}
        bankAccounts={bankAccounts}
        customerMap={customerMap}
        orderNumberById={orderNumberById}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadInvoicesPage(page)}
      />

      <SalesCreditNotesPanel
        creditNotes={creditNotes}
        creditNotesPage={creditNotesPage}
        creditNotesMeta={creditNotesMeta}
        pageBusy={pageBusy === 'creditNotes'}
        creditableReturns={creditableReturns}
        openInvoices={invoices.filter(
          (inv) =>
            (inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID') &&
            Number(inv.totalAmount) - Number(inv.paidAmount) > 1e-9,
        )}
        bankAccounts={bankAccounts}
        customerMap={customerMap}
        returnNumberById={returnNumberById}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadCreditNotesPage(page)}
      />
    </>
  );
}
