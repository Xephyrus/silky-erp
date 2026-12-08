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
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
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
  ApiError,
  inventoryApi,
  purchaseApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
  salesQuoteApi,
  salesReturnApi,
  taxRateApi,
} from '../../lib/api';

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

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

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
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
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
  const [srCustomerId, setSrCustomerId] = useState('');
  const [srSourceSoId, setSrSourceSoId] = useState('');
  const [srQty, setSrQty] = useState('1');
  const [srReason, setSrReason] = useState('');
  const [srItemId, setSrItemId] = useState('');
  const [receivingReturnId, setReceivingReturnId] = useState<string | null>(null);
  const [srReceiveQtys, setSrReceiveQtys] = useState<Record<string, string>>({});

  const [quotes, setQuotes] = useState<SalesQuoteDto[]>([]);
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtItemId, setQtItemId] = useState('');
  const [qtQty, setQtQty] = useState('4');
  const [qtUnitPrice, setQtUnitPrice] = useState('');
  const [qtNotes, setQtNotes] = useState('');

  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [invSoId, setInvSoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const [creditNotes, setCreditNotes] = useState<SalesCreditNoteDto[]>([]);
  const [cnReturnId, setCnReturnId] = useState('');
  const [cnNotes, setCnNotes] = useState('');
  const [cnRefundAmounts, setCnRefundAmounts] = useState<Record<string, string>>({});

  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [shortageOrderId, setShortageOrderId] = useState<string | null>(null);
  const [shortage, setShortage] = useState<SalesOrderPurchaseShortageDto | null>(null);
  const [shortageVendorId, setShortageVendorId] = useState('');

  const customerMap = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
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
      setError(errMessage(err));
    } finally {
      setOrdersLoading(false);
    }
  }, [fetchOrders]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextCustomers,
        nextItems,
        nextWarehouses,
        nextVendors,
        nextPriceLists,
        nextTaxRates,
        pagedOrders,
        pagedReturns,
        pagedQuotes,
        pagedInvoices,
        pagedCreditNotes,
      ] = await Promise.all([
        salesApi.listCustomers({ deletedOnly: showDeletedCustomers || undefined }),
        inventoryApi.listItems(),
        inventoryApi.listWarehouses(),
        purchaseApi.listVendors(),
        salesApi.listPriceLists(),
        taxRateApi.list(),
        fetchOrders(),
        salesReturnApi.list({ page: 1, pageSize: 20 }),
        salesQuoteApi.list({ page: 1, pageSize: 20 }),
        salesInvoiceApi.list({ page: 1, pageSize: 20 }),
        salesCreditNoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setCustomers(nextCustomers);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);
      setPriceLists(nextPriceLists);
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
      setQuotes(pagedQuotes.items);
      setInvoices(pagedInvoices.items);
      setCreditNotes(pagedCreditNotes.items);
      setSoCustomerId((value) => value || nextCustomers[0]?.id || '');
      setSrCustomerId((value) => value || nextCustomers[0]?.id || '');
      setQtCustomerId((value) => value || nextCustomers[0]?.id || '');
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
      setError(errMessage(err));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [fetchOrders, showDeletedCustomers]);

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
    return list ? `${list.code}${list.isDefault ? ' ·默认' : ''}` : priceListId.slice(0, 8);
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
      setMessage('客户已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setMessage('客户已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreCustomer(customer: CustomerDto) {
    setError(null);
    setMessage(null);
    try {
      await salesApi.restoreCustomer(customer.id);
      setMessage('客户已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteCustomer(customer: CustomerDto) {
    if (!window.confirm(`确认删除客户 ${customer.code}？有未结销售单时会被拒绝。`)) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deleteCustomer(customer.id);
      if (editingCustomerId === customer.id) setEditingCustomerId(null);
      setMessage('客户已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setMessage('价目表已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setMessage('价目表已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeletePriceList(list: PriceListDto) {
    if (!window.confirm(`确认删除价目表 ${list.code}？已绑定客户时会被拒绝。`)) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deletePriceList(list.id);
      if (editingPriceListId === list.id) setEditingPriceListId(null);
      setMessage('价目表已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请至少填写一行有效物料与正数数量（单价可空以取价目表）');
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
      setMessage('销售单已创建（DRAFT）');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function runOrderAction(order: SalesOrderDto, action: 'submit' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(`确认删除草稿 ${order.number}？`);
      if (!ok) return;
    }
    if (action === 'submit') {
      if (!shipWarehouseId) {
        setError('提交审批前请选择履约仓库（批准时按该仓预留库存）');
        return;
      }
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await salesApi.submitOrder(order.id, { warehouseId: shipWarehouseId });
        setMessage(`${order.number} 已提交审批`);
      } else if (action === 'cancel') {
        await salesApi.cancelOrder(order.id);
        setMessage(`${order.number} 已取消`);
      } else {
        await salesApi.deleteOrder(order.id);
        setMessage(`${order.number} 已删除`);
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
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function openShortagePurchase(order: SalesOrderDto) {
    setError(null);
    setMessage(null);
    if (!shipWarehouseId) {
      setError('缺料采购前请先选择履约仓库');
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
        setMessage(`${order.number} 在该仓无缺料（可用 + 已关联 PO 已覆盖）`);
      }
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateShortagePurchase(event: SubmitEvent) {
    event.preventDefault();
    if (!shortageOrderId || !shortage) return;
    if (!shortageVendorId) {
      setError('请选择供应商');
      return;
    }
    const shortLines = shortage.lines.filter((line) => line.shortageQuantity > 0);
    if (!shortLines.length) {
      setError('当前无缺料可采购');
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
        `已生成采购草稿 ${created.number}（关联 ${
          orders.find((o) => o.id === shortageOrderId)?.number ?? shortageOrderId.slice(0, 8)
        }）`,
      );
      setShortageOrderId(null);
      setShortage(null);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请至少填写一行有效物料与正数数量（单价可空以取价目表）');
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
      setMessage(`${updated.number} 草稿已更新`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请至少填写一行大于 0 的出货数量');
      return;
    }
    if (!shipWarehouseId) {
      setError('请选择出货仓库');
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
          ? `${order.number} 部分出货`
          : `${order.number} 已出货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请至少填写一行大于 0 的冲回数量');
      return;
    }
    if (!shipWarehouseId) {
      setError('请选择冲回仓库');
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
          ? `${order.number} 已全部冲回出货`
          : `${order.number} 已冲回部分出货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请选择客户、物料并填写正数数量（单价可空以取价目表）');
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
      setMessage(`报价单 ${created.number} 已创建（DRAFT）`);
      setQtNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await salesQuoteApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'send') {
        await salesQuoteApi.send(doc.id);
        setMessage(`${doc.number} 已发送`);
      } else if (action === 'accept') {
        await salesQuoteApi.accept(doc.id);
        setMessage(`${doc.number} 已接受`);
      } else if (action === 'reject') {
        await salesQuoteApi.reject(doc.id);
        setMessage(`${doc.number} 已拒绝`);
      } else if (action === 'cancel') {
        await salesQuoteApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      } else {
        const result = await salesQuoteApi.convert(doc.id);
        setMessage(
          `${doc.number} 已转销售单 ${result.salesOrder.number}（DRAFT，价格已带入）`,
        );
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateSalesInvoice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!invSoId) {
      setError('请选择已出货销售单');
      return;
    }
    setBusyId('create-inv');
    try {
      const created = await salesInvoiceApi.create({
        salesOrderId: invSoId,
        notes: invNotes.trim() || undefined,
        taxRateId: invTaxRateId || undefined,
      });
      setMessage(
        `销售发票 ${created.number} 已创建（DRAFT；净额 ${created.netAmount} / 税额 ${created.taxAmount} / 含税 ${created.totalAmount}）`,
      );
      setInvNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesInvoiceAction(
    doc: SalesInvoiceDto,
    action: 'issue' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await salesInvoiceApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'issue') {
        const issued = await salesInvoiceApi.issue(doc.id);
        setMessage(`${issued.number} 已开票，金额 ${issued.totalAmount}`);
      } else {
        await salesInvoiceApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesPayment(doc: SalesInvoiceDto) {
    setError(null);
    setMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('请填写正数收款金额');
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const updated = await salesInvoiceApi.recordPayment(doc.id, { amount });
      setMessage(
        `${updated.number} 已收款 ${amount}，累计 ${updated.paidAmount}/${updated.totalAmount}（${updated.status}）`,
      );
      setPayAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateSalesCreditNote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!cnReturnId) {
      setError('请选择已入库销售退货单');
      return;
    }
    setBusyId('create-cn');
    try {
      const created = await salesCreditNoteApi.create({
        salesReturnId: cnReturnId,
        notes: cnNotes.trim() || undefined,
      });
      setMessage(`贷项通知 ${created.number} 已创建（DRAFT）`);
      setCnNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await salesCreditNoteApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'issue') {
        const issued = await salesCreditNoteApi.issue(doc.id);
        setMessage(`${issued.number} 已签发，金额 ${issued.totalAmount}`);
      } else {
        await salesCreditNoteApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordSalesCreditRefund(doc: SalesCreditNoteDto) {
    setError(null);
    setMessage(null);
    const amount = Number(cnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('请填写正数退款金额');
      return;
    }
    setBusyId(`cn-pay-${doc.id}`);
    try {
      const updated = await salesCreditNoteApi.recordPayment(doc.id, { amount });
      setMessage(
        `${updated.number} 已退款 ${amount}，累计 ${updated.paidAmount}/${updated.totalAmount}（${updated.status}）`,
      );
      setCnRefundAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请选择客户、物料并填写正数退货数量');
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
      setMessage(`退货单 ${created.number} 已创建（DRAFT）`);
      setSrQty('1');
      setSrReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await salesReturnApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'submit') {
        if (!shipWarehouseId) {
          setError('提交审批前请选择履约仓库');
          return;
        }
        await salesReturnApi.submit(doc.id, { warehouseId: shipWarehouseId });
        setMessage(`${doc.number} 已提交审批`);
      } else {
        await salesReturnApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请至少填写一行大于 0 的收货数量');
      return;
    }
    if (!doc.warehouseId && !shipWarehouseId) {
      setError('请选择仓库');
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
          ? `${doc.number} 部分收货入库`
          : `${doc.number} 已收货入库`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>销售</h1>
            <p className="lede">
              多行草稿可编辑；提交审批前可按履约仓做缺料采购生成关联 DRAFT
              PO；批准后预留可用库存，出货/冲回必须使用同一仓库。退货单独立入库，不改销售单已发数量。
            </p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading="加载销售…" />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>销售</h1>
          <p className="lede">
            多行草稿可编辑；价目表取默认单价；提交审批通过后校验信用并预留库存；提交前可按履约仓做缺料采购生成关联
            DRAFT PO；出货/冲回必须使用同一仓库。退货单独立入库，不改销售单已发数量。
          </p>
        </div>
      </div>
      <StatusBanner
        error={error}
        message={message}
        loading={loading || ordersLoading ? '刷新中…' : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>客户</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-customers"
              name="showDeletedCustomers"
              checked={showDeletedCustomers}
              onCheckedChange={(checked) => setShowDeletedCustomers(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-customers">显示已删除</FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>编码</TableHead>
              <TableHead>名称</TableHead>
              <TableHead>价目表</TableHead>
              <TableHead className="num">信用额度</TableHead>
              <TableHead>联系人</TableHead>
              <TableHead>电话</TableHead>
              <TableHead>地址</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.map((customer) => (
              <TableRow key={customer.id}>
                <TableCell className="mono">{customer.code}</TableCell>
                <TableCell>{customer.name}</TableCell>
                <TableCell className="mono">{priceListLabel(customer.priceListId)}</TableCell>
                <TableCell className="num">
                  {customer.creditLimit == null ? '不限' : customer.creditLimit}
                </TableCell>
                <TableCell>{customer.contactName ?? '—'}</TableCell>
                <TableCell>{customer.contactPhone ?? '—'}</TableCell>
                <TableCell>{customer.address ?? '—'}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  {showDeletedCustomers ? (
                    <Button variant="secondary" onClick={() => void onRestoreCustomer(customer)}>
                      恢复
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={() => startEditCustomer(customer)}>
                        编辑
                      </Button>
                      <Button variant="ghost" onClick={() => void onDeleteCustomer(customer)}>
                        删除
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!showDeletedCustomers ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateCustomer}>
          <label>
            编码
            <Input name="customerCode"
              className="field"
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input name="customerName"
              className="field"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </label>
          <label>
            价目表
            <NativeSelect
              name="customerPriceListId"
              className="w-full"
              value={customerPriceListId}
              onChange={(e) => setCustomerPriceListId(e.target.value)}
            >
              <NativeSelectOption value="">无</NativeSelectOption>
              {priceLists
                .filter((list) => list.isActive)
                .map((list) => (
                  <NativeSelectOption key={list.id} value={list.id}>
                    {list.code} · {list.name}
                    {list.isDefault ? ' ·默认' : ''}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            信用额度
            <Input
              name="customerCreditLimit"
              className="field num"
              value={customerCreditLimit}
              onChange={(e) => setCustomerCreditLimit(e.target.value)}
              placeholder="空=不限"
            />
          </label>
          <label>
            联系人
            <Input name="customerContactName"
              className="field"
              value={customerContactName}
              onChange={(e) => setCustomerContactName(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            电话
            <Input name="customerContactPhone"
              className="field"
              value={customerContactPhone}
              onChange={(e) => setCustomerContactPhone(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            邮箱
            <Input name="customerContactEmail"
              className="field"
              value={customerContactEmail}
              onChange={(e) => setCustomerContactEmail(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            地址
            <Input name="customerAddress"
              className="field"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建客户</Button>
          </div>
        </form>
        {editingCustomerId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateCustomer}>
            <label>
              编码
              <Input name="editCustomerCode"
                className="field"
                value={editCustomerCode}
                onChange={(e) => setEditCustomerCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <Input name="editCustomerName"
                className="field"
                value={editCustomerName}
                onChange={(e) => setEditCustomerName(e.target.value)}
                required
              />
            </label>
            <label>
              价目表
              <NativeSelect
                name="editCustomerPriceListId"
                className="w-full"
                value={editCustomerPriceListId}
                onChange={(e) => setEditCustomerPriceListId(e.target.value)}
              >
                <NativeSelectOption value="">无</NativeSelectOption>
                {priceLists
                  .filter((list) => list.isActive)
                  .map((list) => (
                    <NativeSelectOption key={list.id} value={list.id}>
                      {list.code} · {list.name}
                      {list.isDefault ? ' ·默认' : ''}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </label>
            <label>
              信用额度
              <Input
                name="editCustomerCreditLimit"
                className="field num"
                value={editCustomerCreditLimit}
                onChange={(e) => setEditCustomerCreditLimit(e.target.value)}
                placeholder="空=不限"
              />
            </label>
            <label>
              联系人
              <Input name="editCustomerContactName"
                className="field"
                value={editCustomerContactName}
                onChange={(e) => setEditCustomerContactName(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              电话
              <Input name="editCustomerContactPhone"
                className="field"
                value={editCustomerContactPhone}
                onChange={(e) => setEditCustomerContactPhone(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              邮箱
              <Input name="editCustomerContactEmail"
                className="field"
                value={editCustomerContactEmail}
                onChange={(e) => setEditCustomerContactEmail(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              地址
              <Input name="editCustomerAddress"
                className="field"
                value={editCustomerAddress}
                onChange={(e) => setEditCustomerAddress(e.target.value)}
                placeholder="可选"
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存客户</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingCustomerId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2>价目表</h2>
        <p className="lede">客户价目表优先；否则用默认价目表。销售单/报价可省略单价由服务端取价。</p>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>编码</TableHead>
              <TableHead>名称</TableHead>
              <TableHead>默认</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="num">行数</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {priceLists.map((list) => (
              <TableRow key={list.id}>
                <TableCell className="mono">{list.code}</TableCell>
                <TableCell>{list.name}</TableCell>
                <TableCell>{list.isDefault ? '是' : '—'}</TableCell>
                <TableCell>{list.isActive ? '启用' : '停用'}</TableCell>
                <TableCell className="num">{list.lines.length}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => startEditPriceList(list)}>
                    编辑
                  </Button>
                  <Button variant="ghost" onClick={() => void onDeletePriceList(list)}>
                    删除
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <form className="form-grid mt-4" onSubmit={(e) => void onCreatePriceList(e)}>
          <label>
            编码
            <Input
              name="plCode"
              className="field"
              value={plCode}
              onChange={(e) => setPlCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input
              name="plName"
              className="field"
              value={plName}
              onChange={(e) => setPlName(e.target.value)}
              required
            />
          </label>
          <label>
            物料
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
            单价
            <Input
              name="plUnitPrice"
              className="field num"
              value={plUnitPrice}
              onChange={(e) => setPlUnitPrice(e.target.value)}
              placeholder="可选首行"
            />
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="pl-is-default"
              name="plIsDefault"
              checked={plIsDefault}
              onCheckedChange={(checked) => setPlIsDefault(checked === true)}
            />
            <FieldLabel htmlFor="pl-is-default">设为默认</FieldLabel>
          </Field>
          <div className="form-actions">
            <Button type="submit">新建价目表</Button>
          </div>
        </form>
        {editingPriceListId ? (
          <form className="form-grid mt-4" onSubmit={(e) => void onUpdatePriceList(e)}>
            <label>
              编码
              <Input
                name="editPlCode"
                className="field"
                value={editPlCode}
                onChange={(e) => setEditPlCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <Input
                name="editPlName"
                className="field"
                value={editPlName}
                onChange={(e) => setEditPlName(e.target.value)}
                required
              />
            </label>
            <label>
              物料（upsert 行）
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
              单价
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
              <FieldLabel htmlFor="edit-pl-default">默认</FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-pl-active"
                name="editPlIsActive"
                checked={editPlIsActive}
                onCheckedChange={(checked) => setEditPlIsActive(checked === true)}
              />
              <FieldLabel htmlFor="edit-pl-active">启用</FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">保存价目表</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingPriceListId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>新建销售单</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            客户
            <NativeSelect name="soCustomerId"
              className="w-full"
              value={soCustomerId}
              onChange={(e) => void onSoCustomerChange(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Table className="table mt-3" >
            <TableHeader>
              <TableRow>
                <TableHead>物料</TableHead>
                <TableHead>数量</TableHead>
                <TableHead>单价</TableHead>
                <TableHead>操作</TableHead>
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
                      删除行
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={addDraftLine}>
              添加行
            </Button>
            <Button type="submit">创建草稿</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-toolbar items-end">
          <h2>销售单</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40">
              单号
              <Input name="orderNumber"
                className="field"
                value={orderNumber}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderNumber(e.target.value);
                }}
                placeholder="模糊匹配"
              />
            </label>
            <label className="min-w-40">
              客户
              <NativeSelect name="filterCustomerId"
                className="w-full"
                value={filterCustomerId}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterCustomerId(e.target.value);
                }}
              >
                <NativeSelectOption value="">全部</NativeSelectOption>
                {customers.map((customer) => (
                  <NativeSelectOption key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              状态
              <NativeSelect name="orderStatus"
                className="w-full"
                value={orderStatus}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderStatus(e.target.value);
                }}
              >
                <NativeSelectOption value="">全部</NativeSelectOption>
                {SO_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {status}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-36">
              从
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
              到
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
              履约仓库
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
              拣货库位（预留仍按 FIFO 释放）
              <NativeSelect name="shipBinId"
                className="w-full"
                value={shipBinId}
                onChange={(e) => setShipBinId(e.target.value)}
              >
                <NativeSelectOption value="">FIFO 自动</NativeSelectOption>
                {shipBins.map((bin) => (
                  <NativeSelectOption key={bin.id} value={bin.id}>
                    {bin.code}
                    {bin.isDefault ? ' · 默认' : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              出货批次
              <Input name="shipLotCode"
                className="field"
                value={shipLotCode}
                onChange={(e) => setShipLotCode(e.target.value)}
                placeholder={shipBinId ? '空=无批次' : '选库位后生效'}
                maxLength={64}
                disabled={!shipBinId}
              />
            </label>
          </div>
        </div>
        {loading && !hasLoaded && orders.length === 0 ? (
          <TableSkeleton />
        ) : orders.length === 0 ? (
          <p className="status-msg">暂无销售单</p>
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>客户</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>履约仓</TableHead>
                <TableHead>行摘要</TableHead>
                <TableHead>操作</TableHead>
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
                      {linkedPoCount > 0 ? ` · 关联 PO×${linkedPoCount}` : ''}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {canEdit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => startEditOrder(order)}
                          >
                            编辑
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'delete')}
                          >
                            删除
                          </Button>
                        ) : null}
                        {canShortagePurchase ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => void openShortagePurchase(order)}
                          >
                            缺料采购
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => void runOrderAction(order, 'submit')}
                          >
                            提交审批
                          </Button>
                        ) : null}
                        {canShip ? (
                          <Button
                            disabled={busyId === order.id || !order.warehouseId}
                            onClick={() => startShip(order)}
                          >
                            出货
                          </Button>
                        ) : null}
                        {canUnship ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !order.warehouseId}
                            onClick={() => startUnship(order)}
                          >
                            冲回
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'cancel')}
                          >
                            取消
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
              第 {orderMeta.page}/{orderMeta.totalPages} 页 · 共 {orderMeta.total} 单
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage <= 1 || loading || ordersLoading}
              onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage >= orderMeta.totalPages || loading || ordersLoading}
              onClick={() => setOrderPage((p) => p + 1)}
            >
              下一页
            </Button>
          </div>
        ) : null}

        {shortageOrder && shortage ? (
          <form
            onSubmit={(e) => void onCreateShortagePurchase(e)}
            className="mt-4"
          >
            <h3>
              缺料采购 — <span className="mono">{shortageOrder.number}</span>
            </h3>
            <p className="status-msg">
              按履约仓 ATP 计算缺料（开放量 − 可用 − 已关联未取消
              PO）；将生成 DRAFT 采购单，收货后再确认销售单。
            </p>
            <label>
              供应商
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
              <p className="status-msg">当前仓无缺料可采购。</p>
            ) : (
              <Table className="table mt-3">
                <TableHeader>
                  <TableRow>
                    <TableHead>物料</TableHead>
                    <TableHead>开放量</TableHead>
                    <TableHead>可用</TableHead>
                    <TableHead>已覆盖</TableHead>
                    <TableHead>缺料</TableHead>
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
                {busyId === shortageOrder.id ? '生成中…' : '生成采购草稿'}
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
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {editingOrder ? (
          <form onSubmit={(e) => void onUpdateOrder(e)} className="mt-4">
            <h3>
              编辑草稿 — <span className="mono">{editingOrder.number}</span>
            </h3>
            <label>
              客户
              <NativeSelect name="editCustomerId"
                className="w-full"
                value={editCustomerId}
                onChange={(e) => setEditCustomerId(e.target.value)}
                required
              >
                {customers.map((customer) => (
                  <NativeSelectOption key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <Table className="table mt-3" >
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead>数量</TableHead>
                  <TableHead>单价</TableHead>
                  <TableHead>操作</TableHead>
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
                        删除行
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={addEditLine}>
                添加行
              </Button>
              <Button type="submit" disabled={busyId === editingOrder.id}>
                {busyId === editingOrder.id ? '保存中…' : '保存草稿'}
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
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {shippingOrder ? (
          <form onSubmit={(e) => void onConfirmShip(e)} className="mt-4">
            <h3>
              部分出货 — <span className="mono">{shippingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0" >
              本次数量默认剩余量；填 0 表示本轮不发该行。
            </p>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead className="num">已发/订购</TableHead>
                  <TableHead className="num">剩余</TableHead>
                  <TableHead>本次出货</TableHead>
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
                {busyId === shippingOrder.id ? '出货中…' : '确认出货'}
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
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {unshippingOrder ? (
          <form onSubmit={(e) => void onConfirmUnship(e)} className="mt-4">
            <h3>
              冲回出货 — <span className="mono">{unshippingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0">
              本次数量默认已发量；填 0 表示本轮不冲回该行。
            </p>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead className="num">已发/订购</TableHead>
                  <TableHead>本次冲回</TableHead>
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
                {busyId === unshippingOrder.id ? '冲回中…' : '确认冲回'}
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
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>销售报价单</h2>
        <p className="status-msg mt-0">
          DRAFT → 发送 → 接受后可转为 DRAFT 销售单（行价原样带入，不自动确认/预留）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesQuote}>
          <label>
            客户
            <NativeSelect name="qtCustomerId"
              className="w-full"
              value={qtCustomerId}
              onChange={(e) => setQtCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            物料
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
            数量
            <Input name="qtQty"
              className="field"
              value={qtQty}
              onChange={(e) => setQtQty(e.target.value)}
              required
            />
          </label>
          <label>
            单价
            <Input name="qtUnitPrice"
              className="field"
              value={qtUnitPrice}
              onChange={(e) => setQtUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            备注
            <Input name="qtNotes"
              className="field"
              value={qtNotes}
              onChange={(e) => setQtNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-qt'}>
              新建报价
            </Button>
          </div>
        </form>

        {quotes.length === 0 ? (
          <p className="status-msg">暂无报价单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>客户</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>行摘要</TableHead>
                <TableHead>销售单</TableHead>
                <TableHead>操作</TableHead>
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
                              发送
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'SENT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'accept')}
                            >
                              接受
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'reject')}
                            >
                              拒绝
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ACCEPTED' && !doc.salesOrderId ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesQuoteAction(doc, 'convert')}
                          >
                            转销售单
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
      </div>

      <div className="panel">
        <h2>应收发票</h2>
        <p className="status-msg mt-0">
          仅已出货/部分出货销售单可开票；金额 = Σ(未开票的已出货数量 × 单价) 为含税合计；可选税率，签发时拆净额/税额并过账。同一 SO 可分批开票（先开一部分、继续发货后再开剩余），但同一时间至多一张草稿发票。已签发并过账后不可取消（有付款亦不可取消）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesInvoice}>
          <label>
            销售单
            <NativeSelect name="invSoId"
              className="w-full"
              value={invSoId}
              onChange={(e) => setInvSoId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择销售单</NativeSelectOption>
              {invoiceableSos.map((order) => (
                <NativeSelectOption key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            税率
            <NativeSelect
              name="invTaxRateId"
              className="w-full"
              value={invTaxRateId}
              onChange={(e) => setInvTaxRateId(e.target.value)}
            >
              <NativeSelectOption value="">无税率（税额 0）</NativeSelectOption>
              {taxRates
                .filter((rate) => rate.isActive)
                .map((rate) => (
                  <NativeSelectOption key={rate.id} value={rate.id}>
                    {rate.code} · {(Number(rate.rate) * 100).toFixed(2)}%
                    {rate.isDefault ? '（默认）' : ''}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            备注
            <Input name="invNotes"
              className="field"
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-inv'}>
              新建发票草稿
            </Button>
          </div>
        </form>

        {invoices.length === 0 ? (
          <p className="status-msg">暂无销售发票</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>客户</TableHead>
                <TableHead>销售单</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">净额</TableHead>
                <TableHead className="num">税额</TableHead>
                <TableHead className="num">含税</TableHead>
                <TableHead className="num">已收</TableHead>
                <TableHead>操作</TableHead>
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
                              onClick={() => void runSalesInvoiceAction(doc, 'issue')}
                            >
                              开票
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesInvoiceAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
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
                              placeholder="收款"
                            />
                            <Button
                              disabled={busyId === `pay-${doc.id}`}
                              onClick={() => void onRecordSalesPayment(doc)}
                            >
                              收款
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
      </div>

      <div className="panel">
        <h2>销售退货单</h2>
        <p className="status-msg mt-0">
          可独立创建或关联已出货销售单；提交审批通过后锁仓并收货入库，不影响源单 shippedQuantity。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesReturn}>
          <label>
            客户
            <NativeSelect name="srCustomerId"
              className="w-full"
              value={srCustomerId}
              onChange={(e) => setSrCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            关联销售单（可选）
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
              <NativeSelectOption value="">不关联</NativeSelectOption>
              {returnableSos.map((order) => (
                <NativeSelectOption key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            物料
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
            数量
            <Input name="srQty"
              className="field"
              value={srQty}
              onChange={(e) => setSrQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <Input name="srReason"
              className="field"
              value={srReason}
              onChange={(e) => setSrReason(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-sr'}>
              新建退货单
            </Button>
          </div>
        </form>

        {returns.length === 0 ? (
          <p className="status-msg">暂无退货单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>客户</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>履约仓</TableHead>
                <TableHead>行摘要</TableHead>
                <TableHead>操作</TableHead>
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
                            提交审批
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => startReceiveReturn(doc)}
                          >
                            收货
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'delete')}
                          >
                            删除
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
              退货收货 · {returns.find((row) => row.id === receivingReturnId)?.number}
            </h3>
            <div className="form-grid mb-3">
              <label className="min-w-40">
                库位
                <NativeSelect name="returnBinId"
                  className="w-full"
                  value={returnBinId}
                  onChange={(e) => setReturnBinId(e.target.value)}
                >
                  <NativeSelectOption value="">DEFAULT</NativeSelectOption>
                  {shipBins.map((bin) => (
                    <NativeSelectOption key={bin.id} value={bin.id}>
                      {bin.code}
                      {bin.isDefault ? ' · 默认' : ''}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label className="min-w-40">
                批次
                <Input name="returnLotCode"
                  className="field"
                  value={returnLotCode}
                  onChange={(e) => setReturnLotCode(e.target.value)}
                  placeholder="可选"
                  maxLength={64}
                />
              </label>
            </div>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead className="num">已收/应退</TableHead>
                  <TableHead className="num">本次</TableHead>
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
                确认入库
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
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>贷项通知</h2>
        <p className="status-msg mt-0">
          已入库/部分入库退货可开贷项；金额 = Σ(已收数量 × 单价)；同一退货单至多一张未取消贷项；退款不改库存与原发票金额。已签发并过账后不可取消。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesCreditNote}>
          <label>
            销售退货单
            <NativeSelect name="cnReturnId"
              className="w-full"
              value={cnReturnId}
              onChange={(e) => setCnReturnId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择退货单</NativeSelectOption>
              {creditableReturns.map((doc) => (
                <NativeSelectOption key={doc.id} value={doc.id}>
                  {doc.number} · {doc.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            备注
            <Input name="cnNotes"
              className="field"
              value={cnNotes}
              onChange={(e) => setCnNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-cn'}>
              新建贷项草稿
            </Button>
          </div>
        </form>

        {creditNotes.length === 0 ? (
          <p className="status-msg">暂无贷项通知</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>客户</TableHead>
                <TableHead>退货单</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">金额</TableHead>
                <TableHead className="num">已退</TableHead>
                <TableHead>操作</TableHead>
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
                              签发
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesCreditNoteAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesCreditNoteAction(doc, 'delete')}
                            >
                              删除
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
                              placeholder="退款"
                            />
                            <Button
                              disabled={busyId === `cn-pay-${doc.id}`}
                              onClick={() => void onRecordSalesCreditRefund(doc)}
                            >
                              退款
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
      </div>
    </div>
  );
}
