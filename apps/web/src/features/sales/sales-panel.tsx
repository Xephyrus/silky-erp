'use client';

import {
  Checkbox,
  Field,
  FieldLabel,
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

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { Button } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  ItemDto,
  ListSalesOrdersQuery,
  PageMeta,
  PriceListDto,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
  TaxRateDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import {
  inventoryApi,
  purchaseApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
  salesQuoteApi,
  salesReturnApi,
  taxRateApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const SO_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'CANCELLED',
] as const;

type DraftLine = {
  key: string;
  itemId: string;
  quantity: string;
  unitPrice: string;
};

function newDraftLine(itemId: string, unitPrice = ''): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '4',
    unitPrice,
  };
}

function parseOptionalCreditLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function SalesPanel() {
  const t = useT();
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerMeta, setCustomerMeta] = useState<PageMeta | null>(null);
  const [liveCustomers, setLiveCustomers] = useState<CustomerDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shipWarehouseId, setShipWarehouseId] = useState('');
  const [shipBins, setShipBins] = useState<WarehouseBinDto[]>([]);
  const [shipBinId, setShipBinId] = useState('');
  const [shipLotCode, setShipLotCode] = useState('');
  const [returnBinId, setReturnBinId] = useState('');
  const [returnLotCode, setReturnLotCode] = useState('');

  const [showDeletedCustomers, setShowDeletedCustomers] = useState(false);
  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContactName, setCustomerContactName] = useState('');
  const [customerContactPhone, setCustomerContactPhone] = useState('');
  const [customerContactEmail, setCustomerContactEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPriceListId, setCustomerPriceListId] = useState('');
  const [customerCreditLimit, setCustomerCreditLimit] = useState('');
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editCustomerCode, setEditCustomerCode] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerContactName, setEditCustomerContactName] = useState('');
  const [editCustomerContactPhone, setEditCustomerContactPhone] = useState('');
  const [editCustomerContactEmail, setEditCustomerContactEmail] = useState('');
  const [editCustomerAddress, setEditCustomerAddress] = useState('');
  const [editCustomerPriceListId, setEditCustomerPriceListId] = useState('');
  const [editCustomerCreditLimit, setEditCustomerCreditLimit] = useState('');

  const [priceLists, setPriceLists] = useState<PriceListDto[]>([]);
  const [livePriceLists, setLivePriceLists] = useState<PriceListDto[]>([]);
  const [priceListPage, setPriceListPage] = useState(1);
  const [priceListMeta, setPriceListMeta] = useState<PageMeta | null>(null);
  const [plCode, setPlCode] = useState('');
  const [plName, setPlName] = useState('');
  const [plIsDefault, setPlIsDefault] = useState(false);
  const [plItemId, setPlItemId] = useState('');
  const [plUnitPrice, setPlUnitPrice] = useState('');
  const [editingPriceListId, setEditingPriceListId] = useState<string | null>(null);
  const [editPlCode, setEditPlCode] = useState('');
  const [editPlName, setEditPlName] = useState('');
  const [editPlIsDefault, setEditPlIsDefault] = useState(false);
  const [editPlIsActive, setEditPlIsActive] = useState(true);
  const [editPlItemId, setEditPlItemId] = useState('');
  const [editPlUnitPrice, setEditPlUnitPrice] = useState('');

  const [soCustomerId, setSoCustomerId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null);
  const [shipQtys, setShipQtys] = useState<Record<string, string>>({});
  const [unshippingOrderId, setUnshippingOrderId] = useState<string | null>(null);
  const [unshipQtys, setUnshipQtys] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const [returns, setReturns] = useState<SalesReturnDto[]>([]);
  const [returnsPage, setReturnsPage] = useState(1);
  const [returnsMeta, setReturnsMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [srCustomerId, setSrCustomerId] = useState('');
  const [srSourceSoId, setSrSourceSoId] = useState('');
  const [srQty, setSrQty] = useState('1');
  const [srReason, setSrReason] = useState('');
  const [srItemId, setSrItemId] = useState('');
  const [receivingReturnId, setReceivingReturnId] = useState<string | null>(null);
  const [srReceiveQtys, setSrReceiveQtys] = useState<Record<string, string>>({});

  const [quotes, setQuotes] = useState<SalesQuoteDto[]>([]);
  const [quotesPage, setQuotesPage] = useState(1);
  const [quotesMeta, setQuotesMeta] = useState<PageMeta | null>(null);
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtItemId, setQtItemId] = useState('');
  const [qtQty, setQtQty] = useState('4');
  const [qtUnitPrice, setQtUnitPrice] = useState('');
  const [qtNotes, setQtNotes] = useState('');

  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesMeta, setInvoicesMeta] = useState<PageMeta | null>(null);
  const [invSoId, setInvSoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [invCurrency, setInvCurrency] = useState('CNY');
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const [creditNotes, setCreditNotes] = useState<SalesCreditNoteDto[]>([]);
  const [creditNotesPage, setCreditNotesPage] = useState(1);
  const [creditNotesMeta, setCreditNotesMeta] = useState<PageMeta | null>(null);
  const [cnReturnId, setCnReturnId] = useState('');
  const [cnNotes, setCnNotes] = useState('');
  const [cnCurrency, setCnCurrency] = useState('CNY');
  const [cnExchangeRate, setCnExchangeRate] = useState('1');
  const [cnRefundAmounts, setCnRefundAmounts] = useState<Record<string, string>>({});

  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [shortageOrderId, setShortageOrderId] = useState<string | null>(null);
  const [shortage, setShortage] = useState<SalesOrderPurchaseShortageDto | null>(null);
  const [shortageVendorId, setShortageVendorId] = useState('');

  const customerMap = useMemo(
    () => new Map(liveCustomers.map((customer) => [customer.id, customer])),
    [liveCustomers],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
  const returnableSos = useMemo(
    () =>
      orders.filter(
        (order) =>
          order.status === 'SHIPPED' ||
          order.status === 'PARTIALLY_SHIPPED' ||
          order.status === 'CONFIRMED',
      ),
    [orders],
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

  const fetchOrders = useCallback(async () => {
    return salesApi.listOrders({
      page: orderPage,
      pageSize: 20,
      status: orderStatus
        ? (orderStatus as NonNullable<ListSalesOrdersQuery['status']>)
        : undefined,
      number: orderNumber.trim() || undefined,
      customerId: filterCustomerId || undefined,
      from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
      to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
    });
  }, [
    filterCustomerId,
    filterFrom,
    filterTo,
    orderNumber,
    orderPage,
    orderStatus,
  ]);

  /** Pagination/filter changes only refresh the SO page, not every panel list. */
  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setError(null);
    try {
      const pagedOrders = await fetchOrders();
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      const firstBillable = pagedOrders.items.find(
        (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
      );
      setInvSoId((value) => value || firstBillable?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setOrdersLoading(false);
    }
  }, [fetchOrders, t]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        pagedCustomers,
        liveCustomerPage,
        nextItems,
        nextWarehouses,
        nextVendors,
        pagedPriceLists,
        livePriceListPage,
        nextTaxRates,
        pagedOrders,
        pagedReturns,
        pagedQuotes,
        pagedInvoices,
        pagedCreditNotes,
      ] = await Promise.all([
        salesApi.listCustomers({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedCustomers || undefined,
        }),
        salesApi.listCustomers({ page: 1, pageSize: 100 }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        salesApi.listPriceLists({ page: 1, pageSize: 20 }),
        salesApi.listPriceLists({ page: 1, pageSize: 100 }),
        taxRateApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        fetchOrders(),
        salesReturnApi.list({ page: 1, pageSize: 20 }),
        salesQuoteApi.list({ page: 1, pageSize: 20 }),
        salesInvoiceApi.list({ page: 1, pageSize: 20 }),
        salesCreditNoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setCustomers(pagedCustomers.items);
      setCustomerPage(1);
      setCustomerMeta(pagedCustomers.meta);
      setLiveCustomers(liveCustomerPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);
      setPriceLists(pagedPriceLists.items);
      setPriceListPage(1);
      setPriceListMeta(pagedPriceLists.meta);
      setLivePriceLists(livePriceListPage.items);
      setTaxRates(nextTaxRates);
      setInvTaxRateId(
        (value) =>
          value ||
          nextTaxRates.find((rate) => rate.isDefault && rate.isActive)?.id ||
          nextTaxRates.find((rate) => rate.isActive)?.id ||
          '',
      );
      setPlItemId((value) => value || nextItems.find((item) => item.isActive)?.id || '');
      setEditPlItemId((value) => value || nextItems.find((item) => item.isActive)?.id || '');
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setReturns(pagedReturns.items);
      setReturnsPage(1);
      setReturnsMeta(pagedReturns.meta);
      setQuotes(pagedQuotes.items);
      setQuotesPage(1);
      setQuotesMeta(pagedQuotes.meta);
      setInvoices(pagedInvoices.items);
      setInvoicesPage(1);
      setInvoicesMeta(pagedInvoices.meta);
      setCreditNotes(pagedCreditNotes.items);
      setCreditNotesPage(1);
      setCreditNotesMeta(pagedCreditNotes.meta);
      setSoCustomerId((value) => value || liveCustomerPage.items[0]?.id || '');
      setSrCustomerId((value) => value || liveCustomerPage.items[0]?.id || '');
      setQtCustomerId((value) => value || liveCustomerPage.items[0]?.id || '');
      const firstBillable = pagedOrders.items.find(
        (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
      );
      const firstCreditable = pagedReturns.items.find(
        (doc) => doc.status === 'RECEIVED' || doc.status === 'PARTIALLY_RECEIVED',
      );
      setInvSoId((value) => value || firstBillable?.id || '');
      setCnReturnId((value) => value || firstCreditable?.id || '');
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setSrItemId((value) => value || firstActive?.id || '');
      setQtItemId((value) => value || firstActive?.id || '');
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      setShipWarehouseId(
        (value) =>
          value || nextWarehouses.find((warehouse) => !warehouse.isTransit)?.id || '',
      );
      setShortageVendorId((value) => value || nextVendors[0]?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [fetchOrders, showDeletedCustomers, t]);

  async function loadPriceListsPage(page: number) {
    setPageBusy('price-lists');
    setError(null);
    try {
      const paged = await salesApi.listPriceLists({ page, pageSize: 20 });
      setPriceLists(paged.items);
      setPriceListPage(page);
      setPriceListMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadCustomersPage(page: number) {
    setPageBusy('customers');
    setError(null);
    try {
      const paged = await salesApi.listCustomers({
        page,
        pageSize: 20,
        deletedOnly: showDeletedCustomers || undefined,
      });
      setCustomers(paged.items);
      setCustomerPage(page);
      setCustomerMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadReturnsPage(page: number) {
    setPageBusy('returns');
    setError(null);
    try {
      const paged = await salesReturnApi.list({ page, pageSize: 20 });
      setReturns(paged.items);
      setReturnsPage(page);
      setReturnsMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadQuotesPage(page: number) {
    setPageBusy('quotes');
    setError(null);
    try {
      const paged = await salesQuoteApi.list({ page, pageSize: 20 });
      setQuotes(paged.items);
      setQuotesPage(page);
      setQuotesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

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
    if (initialLoadStarted.current) {
      return;
    }
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) {
      return;
    }
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) {
      return;
    }
    void refresh();
  }, [showDeletedCustomers]);

  useEffect(() => {
    if (!shipWarehouseId) {
      setShipBins([]);
      setShipBinId('');
      return;
    }
    let cancelled = false;
    void inventoryApi
      .listWarehouseBins(shipWarehouseId)
      .then((bins) => {
        if (cancelled) return;
        setShipBins(bins);
        // Keep empty = FIFO; only clear if previous bin is not in this warehouse.
        setShipBinId((prev) =>
          prev && bins.some((bin) => bin.id === prev) ? prev : '',
        );
      })
      .catch(() => {
        if (!cancelled) setShipBins([]);
      });
    return () => {
      cancelled = true;
    };
  }, [shipWarehouseId]);

  function startEditCustomer(customer: CustomerDto) {
    setEditingCustomerId(customer.id);
    setEditCustomerCode(customer.code);
    setEditCustomerName(customer.name);
    setEditCustomerContactName(customer.contactName ?? '');
    setEditCustomerContactPhone(customer.contactPhone ?? '');
    setEditCustomerContactEmail(customer.contactEmail ?? '');
    setEditCustomerAddress(customer.address ?? '');
    setEditCustomerPriceListId(customer.priceListId ?? '');
    setEditCustomerCreditLimit(
      customer.creditLimit == null ? '' : String(customer.creditLimit),
    );
  }

  function priceListLabel(priceListId: string | null): string {
    if (!priceListId) return '—';
    const list = priceLists.find((row) => row.id === priceListId);
    return list ? `${list.code}${list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}` : priceListId.slice(0, 8);
  }

  async function resolveUnitPriceFor(
    customerId: string,
    itemId: string,
  ): Promise<string | null> {
    if (!customerId || !itemId) return null;
    try {
      const hit = await salesApi.resolvePrice({ customerId, itemId });
      return hit.unitPrice == null ? null : String(hit.unitPrice);
    } catch {
      return null;
    }
  }

  async function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    if (patch.itemId) {
      const unitPrice = await resolveUnitPriceFor(soCustomerId, patch.itemId);
      setDraftLines((prev) =>
        prev.map((line) =>
          line.key === key
            ? { ...line, ...patch, ...(unitPrice != null ? { unitPrice } : {}) }
            : line,
        ),
      );
      return;
    }
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function onSoCustomerChange(customerId: string) {
    setSoCustomerId(customerId);
    const next = await Promise.all(
      draftLines.map(async (line) => {
        if (!line.itemId) return line;
        const unitPrice = await resolveUnitPriceFor(customerId, line.itemId);
        return unitPrice == null ? line : { ...line, unitPrice };
      }),
    );
    setDraftLines(next);
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    void (async () => {
      const unitPrice = (await resolveUnitPriceFor(soCustomerId, itemId)) ?? '';
      setDraftLines((prev) => [...prev, newDraftLine(itemId, unitPrice)]);
    })();
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  function startShip(order: SalesOrderDto) {
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      const remaining = Math.max(0, line.quantity - line.shippedQuantity);
      qtys[line.id] = String(remaining);
    }
    if (order.warehouseId) {
      setShipWarehouseId(order.warehouseId);
    }
    setShippingOrderId(order.id);
    setShipQtys(qtys);
    setUnshippingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startUnship(order: SalesOrderDto) {
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      qtys[line.id] = String(Math.max(0, line.shippedQuantity));
    }
    if (order.warehouseId) {
      setShipWarehouseId(order.warehouseId);
    }
    setUnshippingOrderId(order.id);
    setUnshipQtys(qtys);
    setShippingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startEditOrder(order: SalesOrderDto) {
    setEditingOrderId(order.id);
    setEditCustomerId(order.customerId);
    setEditLines(
      order.lines.map((line) => ({
        key: line.id,
        itemId: line.itemId,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setShippingOrderId(null);
    setUnshippingOrderId(null);
    setError(null);
    setMessage(null);
  }

  async function updateEditLine(key: string, patch: Partial<DraftLine>) {
    if (patch.itemId) {
      const unitPrice = await resolveUnitPriceFor(editCustomerId, patch.itemId);
      setEditLines((prev) =>
        prev.map((line) =>
          line.key === key
            ? { ...line, ...patch, ...(unitPrice != null ? { unitPrice } : {}) }
            : line,
        ),
      );
      return;
    }
    setEditLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addEditLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    void (async () => {
      const unitPrice = (await resolveUnitPriceFor(editCustomerId, itemId)) ?? '';
      setEditLines((prev) => [...prev, newDraftLine(itemId, unitPrice)]);
    })();
  }

  function removeEditLine(key: string) {
    setEditLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  async function onCreateCustomer(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await salesApi.createCustomer({
        code: customerCode.trim(),
        name: customerName.trim(),
        contactName: customerContactName.trim() || undefined,
        contactPhone: customerContactPhone.trim() || undefined,
        contactEmail: customerContactEmail.trim() || undefined,
        address: customerAddress.trim() || undefined,
        priceListId: customerPriceListId || null,
        creditLimit: parseOptionalCreditLimit(customerCreditLimit),
      });
      setCustomerCode('');
      setCustomerName('');
      setCustomerContactName('');
      setCustomerContactPhone('');
      setCustomerContactEmail('');
      setCustomerAddress('');
      setCustomerPriceListId('');
      setCustomerCreditLimit('');
      setMessage(t('sales.customers.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onUpdateCustomer(event: SubmitEvent) {
    event.preventDefault();
    if (!editingCustomerId) return;
    setError(null);
    setMessage(null);
    try {
      await salesApi.updateCustomer(editingCustomerId, {
        code: editCustomerCode.trim(),
        name: editCustomerName.trim(),
        contactName: editCustomerContactName.trim() || null,
        contactPhone: editCustomerContactPhone.trim() || null,
        contactEmail: editCustomerContactEmail.trim() || null,
        address: editCustomerAddress.trim() || null,
        priceListId: editCustomerPriceListId || null,
        creditLimit: parseOptionalCreditLimit(editCustomerCreditLimit),
      });
      setEditingCustomerId(null);
      setMessage(t('sales.customers.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onRestoreCustomer(customer: CustomerDto) {
    setError(null);
    setMessage(null);
    try {
      await salesApi.restoreCustomer(customer.id);
      setMessage(t('sales.customers.restored'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteCustomer(customer: CustomerDto) {
    if (!window.confirm(t('sales.customers.confirmDelete', { code: customer.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deleteCustomer(customer.id);
      if (editingCustomerId === customer.id) setEditingCustomerId(null);
      setMessage(t('sales.customers.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  function startEditPriceList(list: PriceListDto) {
    setEditingPriceListId(list.id);
    setEditPlCode(list.code);
    setEditPlName(list.name);
    setEditPlIsDefault(list.isDefault);
    setEditPlIsActive(list.isActive);
    const firstLine = list.lines[0];
    setEditPlItemId(firstLine?.itemId || activeItems[0]?.id || '');
    setEditPlUnitPrice(firstLine ? String(firstLine.unitPrice) : '');
  }

  async function onCreatePriceList(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const unitPrice = Number(plUnitPrice);
    const lines =
      plItemId && Number.isFinite(unitPrice) && unitPrice >= 0
        ? [{ itemId: plItemId, unitPrice }]
        : undefined;
    try {
      await salesApi.createPriceList({
        code: plCode.trim(),
        name: plName.trim(),
        isDefault: plIsDefault,
        lines,
      });
      setPlCode('');
      setPlName('');
      setPlIsDefault(false);
      setPlUnitPrice('');
      setMessage(t('sales.priceLists.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onUpdatePriceList(event: SubmitEvent) {
    event.preventDefault();
    if (!editingPriceListId) return;
    setError(null);
    setMessage(null);
    const current = priceLists.find((row) => row.id === editingPriceListId);
    const unitPrice = Number(editPlUnitPrice);
    let lines = current?.lines.map((line) => ({
      itemId: line.itemId,
      unitPrice: line.unitPrice,
    }));
    if (editPlItemId && Number.isFinite(unitPrice) && unitPrice >= 0) {
      const map = new Map((lines ?? []).map((line) => [line.itemId, line.unitPrice]));
      map.set(editPlItemId, unitPrice);
      lines = [...map.entries()].map(([itemId, price]) => ({
        itemId,
        unitPrice: price,
      }));
    }
    try {
      await salesApi.updatePriceList(editingPriceListId, {
        code: editPlCode.trim(),
        name: editPlName.trim(),
        isDefault: editPlIsDefault,
        isActive: editPlIsActive,
        lines,
      });
      setEditingPriceListId(null);
      setMessage(t('sales.priceLists.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeletePriceList(list: PriceListDto) {
    if (!window.confirm(t('sales.priceLists.confirmDelete', { code: list.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deletePriceList(list.id);
      if (editingPriceListId === list.id) setEditingPriceListId(null);
      setMessage(t('sales.priceLists.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onCreateOrder(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = draftLines.map((line) => {
      const unitPriceRaw = line.unitPrice.trim();
      return {
        itemId: line.itemId,
        quantity: Number(line.quantity),
        ...(unitPriceRaw === ''
          ? {}
          : { unitPrice: Number(unitPriceRaw) }),
      };
    });
    if (
      lines.length === 0 ||
      lines.some(
        (line) =>
          !line.itemId ||
          !(line.quantity > 0) ||
          (line.unitPrice !== undefined &&
            (!Number.isFinite(line.unitPrice) || line.unitPrice < 0)),
      )
    ) {
      setError(t('sales.so.linesInvalid'));
      return;
    }
    try {
      await salesApi.createOrder({
        customerId: soCustomerId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      const unitPrice =
        (await resolveUnitPriceFor(soCustomerId, defaultItemId)) ?? '';
      setDraftLines([newDraftLine(defaultItemId, unitPrice)]);
      setMessage(t('sales.so.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function runOrderAction(order: SalesOrderDto, action: 'submit' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(t('inventory.confirmDeleteDraft', { number: order.number }));
      if (!ok) return;
    }
    if (action === 'submit') {
      if (!shipWarehouseId) {
        setError(t('sales.so.submitNeedsWarehouse'));
        return;
      }
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await salesApi.submitOrder(order.id, { warehouseId: shipWarehouseId });
        setMessage(t('sales.so.submitted', { number: order.number }));
      } else if (action === 'cancel') {
        await salesApi.cancelOrder(order.id);
        setMessage(t('inventory.docCancelled', { number: order.number }));
      } else {
        await salesApi.deleteOrder(order.id);
        setMessage(t('inventory.docDeleted', { number: order.number }));
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
      if (shortageOrderId === order.id) {
        setShortageOrderId(null);
        setShortage(null);
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function openShortagePurchase(order: SalesOrderDto) {
    setError(null);
    setMessage(null);
    if (!shipWarehouseId) {
      setError(t('sales.shortage.warehouseRequired'));
      return;
    }
    setBusyId(order.id);
    try {
      const next = await salesApi.getPurchaseShortage(order.id, shipWarehouseId);
      setShortageOrderId(order.id);
      setShortage(next);
      if (!shortageVendorId && vendors[0]) setShortageVendorId(vendors[0].id);
      const shortCount = next.lines.filter((line) => line.shortageQuantity > 0).length;
      if (!shortCount) {
        setMessage(t('sales.shortage.noShortageCovered', { number: order.number }));
      }
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateShortagePurchase(event: SubmitEvent) {
    event.preventDefault();
    if (!shortageOrderId || !shortage) return;
    if (!shortageVendorId) {
      setError(t('sales.shortage.vendorRequired'));
      return;
    }
    const shortLines = shortage.lines.filter((line) => line.shortageQuantity > 0);
    if (!shortLines.length) {
      setError(t('sales.shortage.noneAvailable'));
      return;
    }
    setBusyId(shortageOrderId);
    setError(null);
    setMessage(null);
    try {
      const created = await salesApi.createPurchaseFromOrder(shortageOrderId, {
        vendorId: shortageVendorId,
        warehouseId: shortage.warehouseId,
      });
      setMessage(
        t('sales.shortage.created', {
          poNumber: created.number,
          soNumber:
            orders.find((o) => o.id === shortageOrderId)?.number ?? shortageOrderId.slice(0, 8),
        }),
      );
      setShortageOrderId(null);
      setShortage(null);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateOrder(event: SubmitEvent) {
    event.preventDefault();
    if (!editingOrderId) return;
    const lines = editLines.map((line) => {
      const unitPriceRaw = line.unitPrice.trim();
      return {
        itemId: line.itemId,
        quantity: Number(line.quantity),
        ...(unitPriceRaw === ''
          ? {}
          : { unitPrice: Number(unitPriceRaw) }),
      };
    });
    if (
      lines.length === 0 ||
      lines.some(
        (line) =>
          !line.itemId ||
          !(line.quantity > 0) ||
          (line.unitPrice !== undefined &&
            (!Number.isFinite(line.unitPrice) || line.unitPrice < 0)),
      )
    ) {
      setError(t('sales.so.linesInvalid'));
      return;
    }
    setBusyId(editingOrderId);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesApi.updateOrder(editingOrderId, {
        customerId: editCustomerId,
        lines,
      });
      setEditingOrderId(null);
      setEditLines([]);
      setMessage(t('sales.so.draftUpdated', { number: updated.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmShip(event: SubmitEvent) {
    event.preventDefault();
    if (!shippingOrderId) return;
    const order = orders.find((row) => row.id === shippingOrderId);
    if (!order) return;

    const useSlice = Boolean(shipBinId);
    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(shipQtys[line.id] ?? '0'),
        ...(useSlice
          ? { binId: shipBinId, lotCode: shipLotCode.trim() }
          : {}),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError(t('sales.ship.qtyRequired'));
      return;
    }
    if (!shipWarehouseId) {
      setError(t('sales.ship.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesApi.shipOrder(order.id, {
        warehouseId: shipWarehouseId,
        lines,
      });
      setShippingOrderId(null);
      setShipQtys({});
      setShipLotCode('');
      setMessage(
        updated.status === 'PARTIALLY_SHIPPED'
          ? t('sales.ship.partial', { number: order.number })
          : t('sales.ship.done', { number: order.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnship(event: SubmitEvent) {
    event.preventDefault();
    if (!unshippingOrderId) return;
    const order = orders.find((row) => row.id === unshippingOrderId);
    if (!order) return;

    const useSlice = Boolean(shipBinId);
    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(unshipQtys[line.id] ?? '0'),
        ...(useSlice
          ? { binId: shipBinId, lotCode: shipLotCode.trim() }
          : {}),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError(t('sales.unship.qtyRequired'));
      return;
    }
    if (!shipWarehouseId) {
      setError(t('sales.unship.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesApi.unshipOrder(order.id, {
        warehouseId: shipWarehouseId,
        ...(useSlice
          ? { binId: shipBinId, lotCode: shipLotCode.trim() }
          : {}),
        lines,
      });
      setUnshippingOrderId(null);
      setUnshipQtys({});
      setShipLotCode('');
      setMessage(
        updated.status === 'CONFIRMED'
          ? t('sales.unship.full', { number: order.number })
          : t('sales.unship.partial', { number: order.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  const shippingOrder = orders.find((order) => order.id === shippingOrderId) ?? null;
  const unshippingOrder = orders.find((order) => order.id === unshippingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;
  const shortageOrder = orders.find((order) => order.id === shortageOrderId) ?? null;

  async function onCreateSalesQuote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(qtQty);
    const unitPriceRaw = qtUnitPrice.trim();
    const unitPrice = unitPriceRaw === '' ? undefined : Number(unitPriceRaw);
    if (
      !qtCustomerId ||
      !qtItemId ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      (unitPrice !== undefined && (!Number.isFinite(unitPrice) || unitPrice < 0))
    ) {
      setError(t('sales.quote.validation'));
      return;
    }
    setBusyId('create-qt');
    try {
      const created = await salesQuoteApi.create({
        customerId: qtCustomerId,
        notes: qtNotes.trim() || undefined,
        lines: [
          {
            itemId: qtItemId,
            quantity: qty,
            ...(unitPrice === undefined ? {} : { unitPrice }),
          },
        ],
      });
      setMessage(t('sales.quote.created', { number: created.number }));
      setQtNotes('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesQuoteAction(
    doc: SalesQuoteDto,
    action: 'send' | 'accept' | 'reject' | 'cancel' | 'convert' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesQuoteApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'send') {
        await salesQuoteApi.send(doc.id);
        setMessage(t('sales.quote.sent', { number: doc.number }));
      } else if (action === 'accept') {
        await salesQuoteApi.accept(doc.id);
        setMessage(t('sales.quote.accepted', { number: doc.number }));
      } else if (action === 'reject') {
        await salesQuoteApi.reject(doc.id);
        setMessage(t('sales.quote.rejected', { number: doc.number }));
      } else if (action === 'cancel') {
        await salesQuoteApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      } else {
        const result = await salesQuoteApi.convert(doc.id);
        setMessage(
          t('sales.quote.converted', {
            number: doc.number,
            soNumber: result.salesOrder.number,
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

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
      const updated = await salesInvoiceApi.recordPayment(doc.id, { amount });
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
    action: 'issue' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesCreditNoteApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'issue') {
        const issued = await salesCreditNoteApi.issue(doc.id);
        setMessage(t('sales.creditNote.issued', { number: issued.number, amount: issued.totalAmount }));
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
      const updated = await salesCreditNoteApi.recordPayment(doc.id, { amount });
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
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateSalesReturn(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(srQty);
    if (!srCustomerId || !srItemId || !Number.isFinite(qty) || qty <= 0) {
      setError(t('sales.return.validation'));
      return;
    }
    setBusyId('create-sr');
    try {
      const sourceSo = srSourceSoId
        ? orders.find((order) => order.id === srSourceSoId)
        : undefined;
      const sourceLine = sourceSo?.lines.find((line) => line.itemId === srItemId);
      const created = await salesReturnApi.create({
        customerId: srCustomerId,
        salesOrderId: srSourceSoId || undefined,
        reason: srReason.trim() || undefined,
        lines: [
          {
            itemId: srItemId,
            quantity: qty,
            unitPrice: sourceLine ? sourceLine.unitPrice : 0,
            salesOrderLineId: sourceLine?.id,
          },
        ],
      });
      setMessage(t('sales.return.created', { number: created.number }));
      setSrQty('1');
      setSrReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesReturnAction(
    doc: SalesReturnDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesReturnApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        if (!shipWarehouseId) {
          setError(t('sales.return.submitNeedsWarehouse'));
          return;
        }
        await salesReturnApi.submit(doc.id, { warehouseId: shipWarehouseId });
        setMessage(t('sales.return.submitted', { number: doc.number }));
      } else {
        await salesReturnApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function startReceiveReturn(doc: SalesReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.quantity - line.receivedQuantity));
    }
    setReceivingReturnId(doc.id);
    setSrReceiveQtys(qtys);
    if (doc.warehouseId) setShipWarehouseId(doc.warehouseId);
  }

  async function onConfirmReceiveReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!receivingReturnId) return;
    const doc = returns.find((row) => row.id === receivingReturnId);
    if (!doc) return;
    const lines = doc.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(srReceiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);
    if (lines.length === 0) {
      setError(t('sales.return.qtyRequired'));
      return;
    }
    if (!doc.warehouseId && !shipWarehouseId) {
      setError(t('sales.return.warehouseRequired'));
      return;
    }
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesReturnApi.receive(doc.id, {
        warehouseId: doc.warehouseId ?? shipWarehouseId,
        binId: returnBinId || undefined,
        lotCode: returnLotCode.trim() || undefined,
        lines,
      });
      setReceivingReturnId(null);
      setSrReceiveQtys({});
      setReturnLotCode('');
      setMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? t('sales.return.partialReceived', { number: doc.number })
          : t('sales.return.received', { number: doc.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <PageHeaderHeading href="/sales">
              {t('sales.pageTitle')}
            </PageHeaderHeading>
            <p className="lede">
              {t('sales.pageLede')}
            </p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading={t('sales.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/sales">
            {t('sales.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">
            {t('sales.pageLede')}
          </p>
        </div>
      </div>
      <StatusBanner
        error={error}
        message={message}
        loading={loading || ordersLoading ? t('common.refreshing') : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('sales.customers.title')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-customers"
              name="showDeletedCustomers"
              checked={showDeletedCustomers}
              onCheckedChange={(checked) => setShowDeletedCustomers(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-customers">{t('common.showDeleted')}</FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('sales.customers.colPriceList')}</TableHead>
              <TableHead className="num">{t('sales.customers.colCreditLimit')}</TableHead>
              <TableHead>{t('common.contactName')}</TableHead>
              <TableHead>{t('common.phone')}</TableHead>
              <TableHead>{t('common.address')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.map((customer) => (
              <TableRow key={customer.id}>
                <TableCell className="mono">{customer.code}</TableCell>
                <TableCell>{customer.name}</TableCell>
                <TableCell className="mono">{priceListLabel(customer.priceListId)}</TableCell>
                <TableCell className="num">
                  {customer.creditLimit == null ? t('sales.customers.creditUnlimited') : customer.creditLimit}
                </TableCell>
                <TableCell>{customer.contactName ?? '—'}</TableCell>
                <TableCell>{customer.contactPhone ?? '—'}</TableCell>
                <TableCell>{customer.address ?? '—'}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  {showDeletedCustomers ? (
                    <Button variant="secondary" onClick={() => void onRestoreCustomer(customer)}>
                      {t('common.restore')}
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={() => startEditCustomer(customer)}>
                        {t('common.edit')}
                      </Button>
                      <Button variant="ghost" onClick={() => void onDeleteCustomer(customer)}>
                        {t('common.delete')}
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          page={customerPage}
          totalPages={customerMeta?.totalPages ?? 1}
          total={customerMeta?.total ?? customers.length}
          busy={pageBusy === 'customers'}
          onChange={(page) => void loadCustomersPage(page)}
        />
        {!showDeletedCustomers ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateCustomer}>
          <label>
            {t('common.encoding')}
            <Input name="customerCode"
              className="field"
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input name="customerName"
              className="field"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('sales.customers.colPriceList')}
            <NativeSelect
              name="customerPriceListId"
              className="w-full"
              value={customerPriceListId}
              onChange={(e) => setCustomerPriceListId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
              {livePriceLists
                .filter((list) => list.isActive)
                .map((list) => (
                  <NativeSelectOption key={list.id} value={list.id}>
                    {list.code} · {list.name}
                    {list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            {t('sales.customers.colCreditLimit')}
            <Input
              name="customerCreditLimit"
              className="field num"
              value={customerCreditLimit}
              onChange={(e) => setCustomerCreditLimit(e.target.value)}
              placeholder={t('sales.customers.creditLimitPlaceholder')}
            />
          </label>
          <label>
            {t('common.contactName')}
            <Input name="customerContactName"
              className="field"
              value={customerContactName}
              onChange={(e) => setCustomerContactName(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('common.phone')}
            <Input name="customerContactPhone"
              className="field"
              value={customerContactPhone}
              onChange={(e) => setCustomerContactPhone(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('common.email')}
            <Input name="customerContactEmail"
              className="field"
              value={customerContactEmail}
              onChange={(e) => setCustomerContactEmail(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('common.address')}
            <Input name="customerAddress"
              className="field"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('sales.customers.create')}</Button>
          </div>
        </form>
        {editingCustomerId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateCustomer}>
            <label>
              {t('common.encoding')}
              <Input name="editCustomerCode"
                className="field"
                value={editCustomerCode}
                onChange={(e) => setEditCustomerCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input name="editCustomerName"
                className="field"
                value={editCustomerName}
                onChange={(e) => setEditCustomerName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('sales.customers.colPriceList')}
              <NativeSelect
                name="editCustomerPriceListId"
                className="w-full"
                value={editCustomerPriceListId}
                onChange={(e) => setEditCustomerPriceListId(e.target.value)}
              >
                <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
                {livePriceLists
                  .filter((list) => list.isActive)
                  .map((list) => (
                    <NativeSelectOption key={list.id} value={list.id}>
                      {list.code} · {list.name}
                      {list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </label>
            <label>
              {t('sales.customers.colCreditLimit')}
              <Input
                name="editCustomerCreditLimit"
                className="field num"
                value={editCustomerCreditLimit}
                onChange={(e) => setEditCustomerCreditLimit(e.target.value)}
                placeholder={t('sales.customers.creditLimitPlaceholder')}
              />
            </label>
            <label>
              {t('common.contactName')}
              <Input name="editCustomerContactName"
                className="field"
                value={editCustomerContactName}
                onChange={(e) => setEditCustomerContactName(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('common.phone')}
              <Input name="editCustomerContactPhone"
                className="field"
                value={editCustomerContactPhone}
                onChange={(e) => setEditCustomerContactPhone(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('common.email')}
              <Input name="editCustomerContactEmail"
                className="field"
                value={editCustomerContactEmail}
                onChange={(e) => setEditCustomerContactEmail(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('common.address')}
              <Input name="editCustomerAddress"
                className="field"
                value={editCustomerAddress}
                onChange={(e) => setEditCustomerAddress(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <div className="form-actions">
              <Button type="submit">{t('sales.customers.save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingCustomerId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2>{t('sales.priceLists.title')}</h2>
        <p className="lede">{t('sales.priceLists.lede')}</p>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('sales.priceLists.colDefault')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="num">{t('sales.priceLists.colLineCount')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {priceLists.map((list) => (
              <TableRow key={list.id}>
                <TableCell className="mono">{list.code}</TableCell>
                <TableCell>{list.name}</TableCell>
                <TableCell>{list.isDefault ? t('common.yes') : '—'}</TableCell>
                <TableCell>{list.isActive ? t('common.active') : t('common.inactive')}</TableCell>
                <TableCell className="num">{list.lines.length}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => startEditPriceList(list)}>
                    {t('common.edit')}
                  </Button>
                  <Button variant="ghost" onClick={() => void onDeletePriceList(list)}>
                    {t('common.delete')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          page={priceListPage}
          totalPages={priceListMeta?.totalPages ?? 1}
          total={priceListMeta?.total ?? priceLists.length}
          busy={pageBusy === 'price-lists'}
          onChange={(page) => void loadPriceListsPage(page)}
        />
        <form className="form-grid mt-4" onSubmit={(e) => void onCreatePriceList(e)}>
          <label>
            {t('common.encoding')}
            <Input
              name="plCode"
              className="field"
              value={plCode}
              onChange={(e) => setPlCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              name="plName"
              className="field"
              value={plName}
              onChange={(e) => setPlName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="plItemId"
              className="w-full"
              value={plItemId}
              onChange={(e) => setPlItemId(e.target.value)}
            >
              {activeItems.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.unitPrice')}
            <Input
              name="plUnitPrice"
              className="field num"
              value={plUnitPrice}
              onChange={(e) => setPlUnitPrice(e.target.value)}
              placeholder={t('sales.priceLists.unitPricePlaceholder')}
            />
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="pl-is-default"
              name="plIsDefault"
              checked={plIsDefault}
              onCheckedChange={(checked) => setPlIsDefault(checked === true)}
            />
            <FieldLabel htmlFor="pl-is-default">{t('sales.priceLists.setDefault')}</FieldLabel>
          </Field>
          <div className="form-actions">
            <Button type="submit">{t('sales.priceLists.create')}</Button>
          </div>
        </form>
        {editingPriceListId ? (
          <form className="form-grid mt-4" onSubmit={(e) => void onUpdatePriceList(e)}>
            <label>
              {t('common.encoding')}
              <Input
                name="editPlCode"
                className="field"
                value={editPlCode}
                onChange={(e) => setEditPlCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                name="editPlName"
                className="field"
                value={editPlName}
                onChange={(e) => setEditPlName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('sales.priceLists.itemUpsert')}
              <NativeSelect
                name="editPlItemId"
                className="w-full"
                value={editPlItemId}
                onChange={(e) => setEditPlItemId(e.target.value)}
              >
                {activeItems.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.sku} · {item.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.unitPrice')}
              <Input
                name="editPlUnitPrice"
                className="field num"
                value={editPlUnitPrice}
                onChange={(e) => setEditPlUnitPrice(e.target.value)}
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-pl-default"
                name="editPlIsDefault"
                checked={editPlIsDefault}
                onCheckedChange={(checked) => setEditPlIsDefault(checked === true)}
              />
              <FieldLabel htmlFor="edit-pl-default">{t('sales.priceLists.default')}</FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-pl-active"
                name="editPlIsActive"
                checked={editPlIsActive}
                onCheckedChange={(checked) => setEditPlIsActive(checked === true)}
              />
              <FieldLabel htmlFor="edit-pl-active">{t('common.active')}</FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">{t('sales.priceLists.save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingPriceListId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>{t('sales.so.createTitle')}</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            {t('sales.so.customer')}
            <NativeSelect name="soCustomerId"
              className="w-full"
              value={soCustomerId}
              onChange={(e) => void onSoCustomerChange(e.target.value)}
              required
            >
              {liveCustomers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Table className="table mt-3" >
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('inventory.quantity')}</TableHead>
                <TableHead>{t('common.unitPrice')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {draftLines.map((line) => (
                <TableRow key={line.key}>
                  <TableCell>
                    <NativeSelect name="line-itemId"
                      className="w-full"
                      value={line.itemId}
                      onChange={(e) => void updateDraftLine(line.key, { itemId: e.target.value })}
                      required
                    >
                      {activeItems.map((item) => (
                        <NativeSelectOption key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <Input name="line-quantity"
                      className="field"
                      value={line.quantity}
                      onChange={(e) => updateDraftLine(line.key, { quantity: e.target.value })}
                      required
                    />
                  </TableCell>
                  <TableCell>
                    <Input name="line-unitPrice"
                      className="field"
                      value={line.unitPrice}
                      onChange={(e) => updateDraftLine(line.key, { unitPrice: e.target.value })}
                      required
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={draftLines.length <= 1}
                      onClick={() => removeDraftLine(line.key)}
                    >
                      {t('sales.lines.remove')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={addDraftLine}>
              {t('sales.lines.add')}
            </Button>
            <Button type="submit">{t('sales.so.createDraft')}</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-toolbar items-end">
          <h2>{t('sales.so.title')}</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40">
              {t('inventory.docNumber')}
              <Input name="orderNumber"
                className="field"
                value={orderNumber}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderNumber(e.target.value);
                }}
                placeholder={t('common.fuzzyMatch')}
              />
            </label>
            <label className="min-w-40">
              {t('sales.so.customer')}
              <NativeSelect name="filterCustomerId"
                className="w-full"
                value={filterCustomerId}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterCustomerId(e.target.value);
                }}
              >
                <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
                {liveCustomers.map((customer) => (
                  <NativeSelectOption key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              {t('common.status')}
              <NativeSelect name="orderStatus"
                className="w-full"
                value={orderStatus}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderStatus(e.target.value);
                }}
              >
                <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
                {SO_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {status}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-36">
              {t('common.from')}
              <Input name="filterFrom"
                className="field"
                type="date"
                value={filterFrom}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterFrom(e.target.value);
                }}
              />
            </label>
            <label className="min-w-36">
              {t('common.to')}
              <Input name="filterTo"
                className="field"
                type="date"
                value={filterTo}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterTo(e.target.value);
                }}
              />
            </label>
            <label className="min-w-55">
              {t('sales.so.fulfillmentWarehouse')}
              <NativeSelect name="shipWarehouseId"
                className="w-full"
                value={shipWarehouseId}
                disabled={Boolean(
                  (shippingOrderId &&
                    orders.find((o) => o.id === shippingOrderId)?.warehouseId) ||
                    (unshippingOrderId &&
                      orders.find((o) => o.id === unshippingOrderId)?.warehouseId),
                )}
                onChange={(e) => {
                  setShipWarehouseId(e.target.value);
                  setShipBinId('');
                }}
              >
                {fulfillmentWarehouses.map((warehouse) => (
                  <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              {t('sales.so.pickBin')}
              <NativeSelect name="shipBinId"
                className="w-full"
                value={shipBinId}
                onChange={(e) => setShipBinId(e.target.value)}
              >
                <NativeSelectOption value="">{t('sales.so.fifoAuto')}</NativeSelectOption>
                {shipBins.map((bin) => (
                  <NativeSelectOption key={bin.id} value={bin.id}>
                    {bin.code}
                    {bin.isDefault ? t('inventory.bins.defaultSuffix') : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              {t('sales.so.shipLot')}
              <Input name="shipLotCode"
                className="field"
                value={shipLotCode}
                onChange={(e) => setShipLotCode(e.target.value)}
                placeholder={shipBinId ? t('sales.so.lotEmptyNone') : t('sales.so.lotNeedsBin')}
                maxLength={64}
                disabled={!shipBinId}
              />
            </label>
          </div>
        </div>
        {loading && !hasLoaded && orders.length === 0 ? (
          <TableSkeleton />
        ) : orders.length === 0 ? (
          <p className="status-msg">{t('sales.so.empty')}</p>
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('sales.so.customer')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('sales.so.colFulfillmentWh')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const customer = customerMap.get(order.customerId);
                const reservedWh = order.warehouseId
                  ? warehouseMap.get(order.warehouseId)
                  : undefined;
                const lineSummary = order.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.shippedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = order.status === 'DRAFT';
                const canEdit = order.status === 'DRAFT';
                const canShortagePurchase = order.status === 'DRAFT';
                const canCancel =
                  order.status === 'DRAFT' ||
                  order.status === 'PENDING_APPROVAL' ||
                  order.status === 'CONFIRMED';
                const canShip =
                  order.status === 'CONFIRMED' || order.status === 'PARTIALLY_SHIPPED';
                const canUnship = order.lines.some((line) => line.shippedQuantity > 0);
                const linkedPoCount = order.linkedPurchaseOrderIds?.length ?? 0;
                return (
                  <TableRow key={order.id}>
                    <TableCell className="mono">{order.number}</TableCell>
                    <TableCell>{customer ? customer.code : order.customerId.slice(0, 8)}</TableCell>
                    <TableCell><StatusBadge status={order.status} /></TableCell>
                    <TableCell>
                      {reservedWh
                        ? `${reservedWh.code}`
                        : order.warehouseId
                          ? order.warehouseId.slice(0, 8)
                          : '—'}
                    </TableCell>
                    <TableCell>
                      {lineSummary || '—'}
                      {linkedPoCount > 0 ? t('sales.so.linkedPo', { count: linkedPoCount }) : ''}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {canEdit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => startEditOrder(order)}
                          >
                            {t('common.edit')}
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        ) : null}
                        {canShortagePurchase ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => void openShortagePurchase(order)}
                          >
                            {t('sales.so.shortagePurchase')}
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => void runOrderAction(order, 'submit')}
                          >
                            {t('sales.so.submitApproval')}
                          </Button>
                        ) : null}
                        {canShip ? (
                          <Button
                            disabled={busyId === order.id || !order.warehouseId}
                            onClick={() => startShip(order)}
                          >
                            {t('sales.ship.action')}
                          </Button>
                        ) : null}
                        {canUnship ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !order.warehouseId}
                            onClick={() => startUnship(order)}
                          >
                            {t('sales.unship.action')}
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {orderMeta ? (
          <div className="form-actions form-actions mt-3 items-center" >
            <span className="status-msg">
              {t('sales.so.pageStatus', {
                page: orderMeta.page,
                totalPages: orderMeta.totalPages,
                total: orderMeta.total,
              })}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage <= 1 || loading || ordersLoading}
              onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
            >
              {t('common.prevPage')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage >= orderMeta.totalPages || loading || ordersLoading}
              onClick={() => setOrderPage((p) => p + 1)}
            >
              {t('common.nextPage')}
            </Button>
          </div>
        ) : null}

        {shortageOrder && shortage ? (
          <form
            onSubmit={(e) => void onCreateShortagePurchase(e)}
            className="mt-4"
          >
            <h3>
              {t('sales.shortage.title', { number: shortageOrder.number })}
            </h3>
            <p className="status-msg">
              {t('sales.shortage.lede')}
            </p>
            <label>
              {t('inventory.vendor')}
              <NativeSelect name="shortageVendorId"
                className="w-full"
                value={shortageVendorId}
                onChange={(e) => setShortageVendorId(e.target.value)}
                required
              >
                {vendors.map((vendor) => (
                  <NativeSelectOption key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            {shortage.lines.filter((line) => line.shortageQuantity > 0).length === 0 ? (
              <p className="status-msg">{t('sales.shortage.noneInWarehouse')}</p>
            ) : (
              <Table className="table mt-3">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('inventory.item')}</TableHead>
                    <TableHead>{t('sales.shortage.colOpen')}</TableHead>
                    <TableHead>{t('inventory.available')}</TableHead>
                    <TableHead>{t('sales.shortage.colCovered')}</TableHead>
                    <TableHead>{t('sales.shortage.colShortage')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shortage.lines
                    .filter((line) => line.shortageQuantity > 0)
                    .map((line) => {
                      const item = itemMap.get(line.itemId);
                      return (
                        <TableRow key={line.itemId}>
                          <TableCell>{item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}</TableCell>
                          <TableCell>{line.openQuantity}</TableCell>
                          <TableCell>{line.availableQuantity}</TableCell>
                          <TableCell>{line.coveredByPoQuantity}</TableCell>
                          <TableCell>{line.shortageQuantity}</TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            )}
            <div className="form-actions mt-3">
              <Button
                type="submit"
                disabled={
                  busyId === shortageOrder.id ||
                  !shortageVendorId ||
                  !shortage.lines.some((line) => line.shortageQuantity > 0)
                }
              >
                {busyId === shortageOrder.id ? t('sales.shortage.generating') : t('sales.shortage.createDraft')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === shortageOrder.id}
                onClick={() => {
                  setShortageOrderId(null);
                  setShortage(null);
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {editingOrder ? (
          <form onSubmit={(e) => void onUpdateOrder(e)} className="mt-4">
            <h3>
              {t('sales.so.editDraftTitle', { number: editingOrder.number })}
            </h3>
            <label>
              {t('sales.so.customer')}
              <NativeSelect name="editCustomerId"
                className="w-full"
                value={editCustomerId}
                onChange={(e) => setEditCustomerId(e.target.value)}
                required
              >
                {liveCustomers.map((customer) => (
                  <NativeSelectOption key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <Table className="table mt-3" >
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead>{t('inventory.quantity')}</TableHead>
                  <TableHead>{t('common.unitPrice')}</TableHead>
                  <TableHead>{t('common.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {editLines.map((line) => (
                  <TableRow key={line.key}>
                    <TableCell>
                      <NativeSelect name="line-itemId-2"
                        className="w-full"
                        value={line.itemId}
                        onChange={(e) => void updateEditLine(line.key, { itemId: e.target.value })}
                        required
                      >
                        {activeItems.map((item) => (
                          <NativeSelectOption key={item.id} value={item.id}>
                            {item.sku} · {item.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </TableCell>
                    <TableCell>
                      <Input name="line-quantity-2"
                        className="field"
                        value={line.quantity}
                        onChange={(e) => updateEditLine(line.key, { quantity: e.target.value })}
                        required
                      />
                    </TableCell>
                    <TableCell>
                      <Input name="line-unitPrice-2"
                        className="field"
                        value={line.unitPrice}
                        onChange={(e) => updateEditLine(line.key, { unitPrice: e.target.value })}
                        required
                      />
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={editLines.length <= 1}
                        onClick={() => removeEditLine(line.key)}
                      >
                        {t('sales.lines.remove')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={addEditLine}>
                {t('sales.lines.add')}
              </Button>
              <Button type="submit" disabled={busyId === editingOrder.id}>
                {busyId === editingOrder.id ? t('common.saving') : t('sales.so.saveDraft')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === editingOrder.id}
                onClick={() => {
                  setEditingOrderId(null);
                  setEditLines([]);
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {shippingOrder ? (
          <form onSubmit={(e) => void onConfirmShip(e)} className="mt-4">
            <h3>
              {t('sales.ship.title', { number: shippingOrder.number })}
            </h3>
            <p className="status-msg mt-0" >
              {t('sales.ship.hint')}
            </p>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('sales.ship.shippedOrdered')}</TableHead>
                  <TableHead className="num">{t('sales.ship.remaining')}</TableHead>
                  <TableHead>{t('sales.ship.thisQty')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.shippedQuantity);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? (
                          <>
                            <span className="mono">{item.sku}</span> · {item.name}
                          </>
                        ) : (
                          <span className="mono">{line.itemId.slice(0, 8)}</span>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {line.shippedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">{remaining}</TableCell>
                      <TableCell>
                        <Input name="shipQtys"
                          className="field"
                          value={shipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setShipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={remaining <= 0}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === shippingOrder.id}>
                {busyId === shippingOrder.id ? t('sales.ship.busy') : t('sales.ship.confirm')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === shippingOrder.id}
                onClick={() => {
                  setShippingOrderId(null);
                  setShipQtys({});
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {unshippingOrder ? (
          <form onSubmit={(e) => void onConfirmUnship(e)} className="mt-4">
            <h3>
              {t('sales.unship.title', { number: unshippingOrder.number })}
            </h3>
            <p className="status-msg mt-0">
              {t('sales.unship.hint')}
            </p>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('sales.ship.shippedOrdered')}</TableHead>
                  <TableHead>{t('sales.unship.thisQty')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unshippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? (
                          <>
                            <span className="mono">{item.sku}</span> · {item.name}
                          </>
                        ) : (
                          <span className="mono">{line.itemId.slice(0, 8)}</span>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {line.shippedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell>
                        <Input name="unshipQtys"
                          className="field"
                          value={unshipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnshipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={line.shippedQuantity <= 0}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === unshippingOrder.id}>
                {busyId === unshippingOrder.id ? t('sales.unship.busy') : t('sales.unship.confirm')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === unshippingOrder.id}
                onClick={() => {
                  setUnshippingOrderId(null);
                  setUnshipQtys({});
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>{t('sales.quote.title')}</h2>
        <p className="status-msg mt-0">
          {t('sales.quote.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesQuote}>
          <label>
            {t('sales.so.customer')}
            <NativeSelect name="qtCustomerId"
              className="w-full"
              value={qtCustomerId}
              onChange={(e) => setQtCustomerId(e.target.value)}
              required
            >
              {liveCustomers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect name="qtItemId"
              className="w-full"
              value={qtItemId}
              onChange={(e) => setQtItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.quantity')}
            <Input name="qtQty"
              className="field"
              value={qtQty}
              onChange={(e) => setQtQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.unitPrice')}
            <Input name="qtUnitPrice"
              className="field"
              value={qtUnitPrice}
              onChange={(e) => setQtUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.notes')}
            <Input name="qtNotes"
              className="field"
              value={qtNotes}
              onChange={(e) => setQtNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-qt'}>
              {t('sales.quote.create')}
            </Button>
          </div>
        </form>

        {quotes.length === 0 ? (
          <p className="status-msg">{t('sales.quote.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('sales.so.customer')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('sales.quote.colSalesOrder')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotes.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const lineSummary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.quantity}@${line.unitPrice}`;
                  })
                  .join(', ');
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{lineSummary || '—'}</TableCell>
                    <TableCell className="mono">
                      {doc.salesOrderId ? doc.salesOrderId.slice(0, 8) : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'send')}
                            >
                              {t('sales.quote.send')}
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'SENT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'accept')}
                            >
                              {t('sales.quote.accept')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'reject')}
                            >
                              {t('sales.quote.reject')}
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ACCEPTED' && !doc.salesOrderId ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesQuoteAction(doc, 'convert')}
                          >
                            {t('sales.quote.convert')}
                          </Button>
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
          page={quotesPage}
          totalPages={quotesMeta?.totalPages ?? 1}
          total={quotesMeta?.total ?? quotes.length}
          busy={pageBusy === 'quotes'}
          onChange={(page) => void loadQuotesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('sales.invoice.title')}</h2>
        <p className="status-msg mt-0">
          {t('sales.invoice.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesInvoice}>
          <label>
            {t('sales.invoice.soLabel')}
            <NativeSelect name="invSoId"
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
              className="field"
              value={invCurrency}
              onChange={(e) => setInvCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="CNY"
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              className="field"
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
              className="field"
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
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const canPay =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(0, Number(doc.totalAmount) - Number(doc.paidAmount));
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
                    <TableCell className="num">{doc.exchangeRate}</TableCell>
                    <TableCell className="num">{doc.netAmount}</TableCell>
                    <TableCell className="num">{doc.taxAmount}</TableCell>
                    <TableCell className="num">{doc.totalAmount}</TableCell>
                    <TableCell className="num">{doc.paidAmount}</TableCell>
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
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesInvoiceAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'PENDING_APPROVAL' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canPay ? (
                          <>
                            <Input name="payAmounts"
                              className="field max-w-28"
                              value={payAmounts[doc.id] ?? String(openBalance || '')}
                              onChange={(e) =>
                                setPayAmounts((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                              placeholder={t('sales.invoice.payPlaceholder')}
                            />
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
        <h2>{t('sales.return.title')}</h2>
        <p className="status-msg mt-0">
          {t('sales.return.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesReturn}>
          <label>
            {t('sales.so.customer')}
            <NativeSelect name="srCustomerId"
              className="w-full"
              value={srCustomerId}
              onChange={(e) => setSrCustomerId(e.target.value)}
              required
            >
              {liveCustomers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('sales.return.sourceSo')}
            <NativeSelect name="srSourceSoId"
              className="w-full"
              value={srSourceSoId}
              onChange={(e) => {
                const id = e.target.value;
                setSrSourceSoId(id);
                const so = orders.find((row) => row.id === id);
                if (so) {
                  setSrCustomerId(so.customerId);
                  const line = so.lines.find((row) => row.shippedQuantity > 0) ?? so.lines[0];
                  if (line) {
                    setSrItemId(line.itemId);
                    setSrQty(String(Math.max(1, line.shippedQuantity)));
                  }
                }
              }}
            >
              <NativeSelectOption value="">{t('sales.return.noLink')}</NativeSelectOption>
              {returnableSos.map((order) => (
                <NativeSelectOption key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect name="srItemId"
              className="w-full"
              value={srItemId}
              onChange={(e) => setSrItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.quantity')}
            <Input name="srQty"
              className="field"
              value={srQty}
              onChange={(e) => setSrQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.reason')}
            <Input name="srReason"
              className="field"
              value={srReason}
              onChange={(e) => setSrReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-sr'}>
              {t('sales.return.create')}
            </Button>
          </div>
        </form>

        {returns.length === 0 ? (
          <p className="status-msg">{t('sales.return.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('sales.so.customer')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('sales.so.colFulfillmentWh')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {returns.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const wh = doc.warehouseId ? warehouseMap.get(doc.warehouseId) : undefined;
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.receivedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = doc.status === 'DRAFT';
                const canReceive =
                  doc.status === 'CONFIRMED' || doc.status === 'PARTIALLY_RECEIVED';
                const canCancel =
                  (doc.status === 'DRAFT' ||
                    doc.status === 'PENDING_APPROVAL' ||
                    doc.status === 'CONFIRMED') &&
                  doc.lines.every((line) => line.receivedQuantity === 0);
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{wh ? wh.code : doc.warehouseId ? doc.warehouseId.slice(0, 8) : '—'}</TableCell>
                    <TableCell>{summary || '—'}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id || !shipWarehouseId}
                            onClick={() => void runSalesReturnAction(doc, 'submit')}
                          >
                            {t('sales.so.submitApproval')}
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => startReceiveReturn(doc)}
                          >
                            {t('sales.return.receive')}
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {receivingReturnId ? (
          <form className="mt-4" onSubmit={onConfirmReceiveReturn}>
            <h3 className="mb-2 text-sm font-medium">
              {t('sales.return.receiveTitle', {
                number: returns.find((row) => row.id === receivingReturnId)?.number ?? '',
              })}
            </h3>
            <div className="form-grid mb-3">
              <label className="min-w-40">
                {t('inventory.bin')}
                <NativeSelect name="returnBinId"
                  className="w-full"
                  value={returnBinId}
                  onChange={(e) => setReturnBinId(e.target.value)}
                >
                  <NativeSelectOption value="">DEFAULT</NativeSelectOption>
                  {shipBins.map((bin) => (
                    <NativeSelectOption key={bin.id} value={bin.id}>
                      {bin.code}
                      {bin.isDefault ? t('inventory.bins.defaultSuffix') : ''}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label className="min-w-40">
                {t('inventory.lot')}
                <Input name="returnLotCode"
                  className="field"
                  value={returnLotCode}
                  onChange={(e) => setReturnLotCode(e.target.value)}
                  placeholder={t('common.optional')}
                  maxLength={64}
                />
              </label>
            </div>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('sales.return.receivedExpected')}</TableHead>
                  <TableHead className="num">{t('sales.return.thisQty')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(returns.find((row) => row.id === receivingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>{item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}</TableCell>
                      <TableCell className="num">
                        {line.receivedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">
                        <Input name="srReceiveQtys"
                          className="field"
                          value={srReceiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setSrReceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === receivingReturnId}>
                {t('sales.return.confirmReceive')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setReceivingReturnId(null);
                  setSrReceiveQtys({});
                  setReturnLotCode('');
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
        <Pager
          page={returnsPage}
          totalPages={returnsMeta?.totalPages ?? 1}
          total={returnsMeta?.total ?? returns.length}
          busy={pageBusy === 'returns'}
          onChange={(page) => void loadReturnsPage(page)}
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
            <NativeSelect name="cnReturnId"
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
              className="field"
              value={cnCurrency}
              onChange={(e) => setCnCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="CNY"
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              className="field"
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
              className="field"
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
                  Number(doc.totalAmount) - Number(doc.paidAmount),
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
                    <TableCell className="num">{doc.exchangeRate}</TableCell>
                    <TableCell className="num">{doc.totalAmount}</TableCell>
                    <TableCell className="num">{doc.paidAmount}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesCreditNoteAction(doc, 'issue')}
                            >
                              {t('sales.creditNote.issue')}
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesCreditNoteAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesCreditNoteAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {canRefund ? (
                          <>
                            <Input name="cnRefundAmounts"
                              className="field max-w-28"
                              value={cnRefundAmounts[doc.id] ?? String(openBalance || '')}
                              onChange={(e) =>
                                setCnRefundAmounts((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                              placeholder={t('sales.creditNote.refundPlaceholder')}
                            />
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
    </div>
  );
}
