'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { InlineLoading } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  ItemDto,
  ListSalesOrdersQuery,
  PageMeta,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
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

function newDraftLine(itemId: string): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '4',
    unitPrice: '20',
  };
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
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editCustomerCode, setEditCustomerCode] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerContactName, setEditCustomerContactName] = useState('');
  const [editCustomerContactPhone, setEditCustomerContactPhone] = useState('');
  const [editCustomerContactEmail, setEditCustomerContactEmail] = useState('');
  const [editCustomerAddress, setEditCustomerAddress] = useState('');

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
  const [qtUnitPrice, setQtUnitPrice] = useState('20');
  const [qtNotes, setQtNotes] = useState('');

  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [invSoId, setInvSoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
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

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextCustomers,
        nextItems,
        nextWarehouses,
        nextVendors,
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
        salesApi.listOrders({
          page: orderPage,
          pageSize: 20,
          status: orderStatus
            ? (orderStatus as NonNullable<ListSalesOrdersQuery['status']>)
            : undefined,
          number: orderNumber.trim() || undefined,
          customerId: filterCustomerId || undefined,
          from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
          to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
        }),
        salesReturnApi.list({ page: 1, pageSize: 20 }),
        salesQuoteApi.list({ page: 1, pageSize: 20 }),
        salesInvoiceApi.list({ page: 1, pageSize: 20 }),
        salesCreditNoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setCustomers(nextCustomers);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setReturns(pagedReturns.items);
      setQuotes(pagedQuotes.items);
      setInvoices(pagedInvoices.items);
      setCreditNotes(pagedCreditNotes.items);
      if (!soCustomerId && nextCustomers[0]) setSoCustomerId(nextCustomers[0].id);
      if (!srCustomerId && nextCustomers[0]) setSrCustomerId(nextCustomers[0].id);
      if (!qtCustomerId && nextCustomers[0]) setQtCustomerId(nextCustomers[0].id);
      if (
        !invSoId &&
        pagedOrders.items.find(
          (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
        )
      ) {
        const firstBillable = pagedOrders.items.find(
          (order) => order.status === 'SHIPPED' || order.status === 'PARTIALLY_SHIPPED',
        );
        if (firstBillable) setInvSoId(firstBillable.id);
      }
      if (!cnReturnId) {
        const firstCreditable = pagedReturns.items.find(
          (doc) => doc.status === 'RECEIVED' || doc.status === 'PARTIALLY_RECEIVED',
        );
        if (firstCreditable) setCnReturnId(firstCreditable.id);
      }
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      if (!srItemId && firstActive) setSrItemId(firstActive.id);
      if (!qtItemId && firstActive) setQtItemId(firstActive.id);
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      if (!shipWarehouseId && nextWarehouses[0]) setShipWarehouseId(nextWarehouses[0].id);
      if (!shortageVendorId && nextVendors[0]) setShortageVendorId(nextVendors[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    filterCustomerId,
    filterFrom,
    filterTo,
    invSoId,
    orderNumber,
    orderPage,
    orderStatus,
    shipWarehouseId,
    shortageVendorId,
    showDeletedCustomers,
    soCustomerId,
    srCustomerId,
    srItemId,
    qtCustomerId,
    qtItemId,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
  }

  function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setDraftLines((prev) => [...prev, newDraftLine(itemId)]);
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

  function updateEditLine(key: string, patch: Partial<DraftLine>) {
    setEditLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addEditLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setEditLines((prev) => [...prev, newDraftLine(itemId)]);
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
      });
      setCustomerCode('');
      setCustomerName('');
      setCustomerContactName('');
      setCustomerContactPhone('');
      setCustomerContactEmail('');
      setCustomerAddress('');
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

  async function onCreateOrder(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = draftLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError('请至少填写一行有效物料与正数数量');
      return;
    }
    try {
      await salesApi.createOrder({
        customerId: soCustomerId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      setMessage('销售单已创建（DRAFT）');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function runOrderAction(order: SalesOrderDto, action: 'confirm' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(`确认删除草稿 ${order.number}？`);
      if (!ok) return;
    }
    if (action === 'confirm') {
      if (!shipWarehouseId) {
        setError('确认前请选择履约仓库（将按该仓预留库存）');
        return;
      }
    }
    setBusyId(order.id);
    try {
      if (action === 'confirm') {
        await salesApi.confirmOrder(order.id, { warehouseId: shipWarehouseId });
        setMessage(`${order.number} 已确认并预留库存`);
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
    const lines = editLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError('请至少填写一行有效物料与正数数量');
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
    const unitPrice = Number(qtUnitPrice);
    if (
      !qtCustomerId ||
      !qtItemId ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0
    ) {
      setError('请选择客户、物料并填写正数数量与非负单价');
      return;
    }
    setBusyId('create-qt');
    try {
      const created = await salesQuoteApi.create({
        customerId: qtCustomerId,
        notes: qtNotes.trim() || undefined,
        lines: [{ itemId: qtItemId, quantity: qty, unitPrice }],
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
      });
      setMessage(`销售发票 ${created.number} 已创建（DRAFT）`);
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
    action: 'confirm' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await salesReturnApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'confirm') {
        if (!shipWarehouseId) {
          setError('确认前请选择履约仓库');
          return;
        }
        await salesReturnApi.confirm(doc.id, { warehouseId: shipWarehouseId });
        setMessage(`${doc.number} 已确认`);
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

  return (
    <div className="page">
      <h1>销售</h1>
      <p>
        多行草稿可编辑；确认前可按履约仓做缺料采购生成关联 DRAFT
        PO；确认时预留可用库存，出货/冲回必须使用同一仓库。退货单独立入库，不改销售单已发数量。
      </p>
      <StatusBanner error={error} message={message} />

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">客户</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedCustomers}
              onChange={(e) => setShowDeletedCustomers(e.target.checked)}
            />
            显示已删除
          </label>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>编码</th>
              <th>名称</th>
              <th>联系人</th>
              <th>电话</th>
              <th>地址</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td className="mono">{customer.code}</td>
                <td>{customer.name}</td>
                <td>{customer.contactName ?? '—'}</td>
                <td>{customer.contactPhone ?? '—'}</td>
                <td>{customer.address ?? '—'}</td>
                <td className="flex flex-wrap gap-2">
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showDeletedCustomers ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateCustomer}>
          <label>
            编码
            <input
              className="field"
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
              className="field"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </label>
          <label>
            联系人
            <input
              className="field"
              value={customerContactName}
              onChange={(e) => setCustomerContactName(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            电话
            <input
              className="field"
              value={customerContactPhone}
              onChange={(e) => setCustomerContactPhone(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            邮箱
            <input
              className="field"
              value={customerContactEmail}
              onChange={(e) => setCustomerContactEmail(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            地址
            <input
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
              <input
                className="field"
                value={editCustomerCode}
                onChange={(e) => setEditCustomerCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editCustomerName}
                onChange={(e) => setEditCustomerName(e.target.value)}
                required
              />
            </label>
            <label>
              联系人
              <input
                className="field"
                value={editCustomerContactName}
                onChange={(e) => setEditCustomerContactName(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              电话
              <input
                className="field"
                value={editCustomerContactPhone}
                onChange={(e) => setEditCustomerContactPhone(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              邮箱
              <input
                className="field"
                value={editCustomerContactEmail}
                onChange={(e) => setEditCustomerContactEmail(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              地址
              <input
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
        <h2 className="mb-3 text-base">新建销售单</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            客户
            <select
              className="field"
              value={soCustomerId}
              onChange={(e) => setSoCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </option>
              ))}
            </select>
          </label>
          <table className="table mt-3" >
            <thead>
              <tr>
                <th>物料</th>
                <th>数量</th>
                <th>单价</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {draftLines.map((line) => (
                <tr key={line.key}>
                  <td>
                    <select
                      className="field"
                      value={line.itemId}
                      onChange={(e) => updateDraftLine(line.key, { itemId: e.target.value })}
                      required
                    >
                      {activeItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="field"
                      value={line.quantity}
                      onChange={(e) => updateDraftLine(line.key, { quantity: e.target.value })}
                      required
                    />
                  </td>
                  <td>
                    <input
                      className="field"
                      value={line.unitPrice}
                      onChange={(e) => updateDraftLine(line.key, { unitPrice: e.target.value })}
                      required
                    />
                  </td>
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={draftLines.length <= 1}
                      onClick={() => removeDraftLine(line.key)}
                    >
                      删除行
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={addDraftLine}>
              添加行
            </Button>
            <Button type="submit">创建草稿</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
          <h2 className="m-0 text-base">销售单</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40">
              单号
              <input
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
              <select
                className="field"
                value={filterCustomerId}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterCustomerId(e.target.value);
                }}
              >
                <option value="">全部</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-40">
              状态
              <select
                className="field"
                value={orderStatus}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderStatus(e.target.value);
                }}
              >
                <option value="">全部</option>
                {SO_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-36">
              从
              <input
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
              <input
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
              <select
                className="field"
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
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-40">
              出货库位
              <select
                className="field"
                value={shipBinId}
                onChange={(e) => setShipBinId(e.target.value)}
              >
                <option value="">FIFO 自动</option>
                {shipBins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.code}
                    {bin.isDefault ? ' · 默认' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-40">
              出货批次
              <input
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
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : orders.length === 0 ? (
          <p className="status-msg">暂无销售单</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>状态</th>
                <th>履约仓</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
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
                const canConfirm = order.status === 'DRAFT';
                const canEdit = order.status === 'DRAFT';
                const canShortagePurchase = order.status === 'DRAFT';
                const canCancel = order.status === 'DRAFT' || order.status === 'CONFIRMED';
                const canShip =
                  order.status === 'CONFIRMED' || order.status === 'PARTIALLY_SHIPPED';
                const canUnship = order.lines.some((line) => line.shippedQuantity > 0);
                const linkedPoCount = order.linkedPurchaseOrderIds?.length ?? 0;
                return (
                  <tr key={order.id}>
                    <td className="mono">{order.number}</td>
                    <td>{customer ? customer.code : order.customerId.slice(0, 8)}</td>
                    <td><StatusBadge status={order.status} /></td>
                    <td>
                      {reservedWh
                        ? `${reservedWh.code}`
                        : order.warehouseId
                          ? order.warehouseId.slice(0, 8)
                          : '—'}
                    </td>
                    <td>
                      {lineSummary || '—'}
                      {linkedPoCount > 0 ? ` · 关联 PO×${linkedPoCount}` : ''}
                    </td>
                    <td>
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
                        {canConfirm ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => void runOrderAction(order, 'confirm')}
                          >
                            确认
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {orderMeta ? (
          <div className="form-actions form-actions mt-3 items-center" >
            <span className="status-msg">
              第 {orderMeta.page}/{orderMeta.totalPages} 页 · 共 {orderMeta.total} 单
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage <= 1 || loading}
              onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage >= orderMeta.totalPages || loading}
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
              <select
                className="field"
                value={shortageVendorId}
                onChange={(e) => setShortageVendorId(e.target.value)}
                required
              >
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
                  </option>
                ))}
              </select>
            </label>
            {shortage.lines.filter((line) => line.shortageQuantity > 0).length === 0 ? (
              <p className="status-msg">当前仓无缺料可采购。</p>
            ) : (
              <table className="table mt-3">
                <thead>
                  <tr>
                    <th>物料</th>
                    <th>开放量</th>
                    <th>可用</th>
                    <th>已覆盖</th>
                    <th>缺料</th>
                  </tr>
                </thead>
                <tbody>
                  {shortage.lines
                    .filter((line) => line.shortageQuantity > 0)
                    .map((line) => {
                      const item = itemMap.get(line.itemId);
                      return (
                        <tr key={line.itemId}>
                          <td>{item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}</td>
                          <td>{line.openQuantity}</td>
                          <td>{line.availableQuantity}</td>
                          <td>{line.coveredByPoQuantity}</td>
                          <td>{line.shortageQuantity}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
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
              <select
                className="field"
                value={editCustomerId}
                onChange={(e) => setEditCustomerId(e.target.value)}
                required
              >
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <table className="table mt-3" >
              <thead>
                <tr>
                  <th>物料</th>
                  <th>数量</th>
                  <th>单价</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {editLines.map((line) => (
                  <tr key={line.key}>
                    <td>
                      <select
                        className="field"
                        value={line.itemId}
                        onChange={(e) => updateEditLine(line.key, { itemId: e.target.value })}
                        required
                      >
                        {activeItems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.sku} · {item.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="field"
                        value={line.quantity}
                        onChange={(e) => updateEditLine(line.key, { quantity: e.target.value })}
                        required
                      />
                    </td>
                    <td>
                      <input
                        className="field"
                        value={line.unitPrice}
                        onChange={(e) => updateEditLine(line.key, { unitPrice: e.target.value })}
                        required
                      />
                    </td>
                    <td>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={editLines.length <= 1}
                        onClick={() => removeEditLine(line.key)}
                      >
                        删除行
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已发/订购</th>
                  <th className="num">剩余</th>
                  <th>本次出货</th>
                </tr>
              </thead>
              <tbody>
                {shippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.shippedQuantity);
                  return (
                    <tr key={line.id}>
                      <td>
                        {item ? (
                          <>
                            <span className="mono">{item.sku}</span> · {item.name}
                          </>
                        ) : (
                          <span className="mono">{line.itemId.slice(0, 8)}</span>
                        )}
                      </td>
                      <td className="num">
                        {line.shippedQuantity}/{line.quantity}
                      </td>
                      <td className="num">{remaining}</td>
                      <td>
                        <input
                          className="field"
                          value={shipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setShipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={remaining <= 0}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已发/订购</th>
                  <th>本次冲回</th>
                </tr>
              </thead>
              <tbody>
                {unshippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  return (
                    <tr key={line.id}>
                      <td>
                        {item ? (
                          <>
                            <span className="mono">{item.sku}</span> · {item.name}
                          </>
                        ) : (
                          <span className="mono">{line.itemId.slice(0, 8)}</span>
                        )}
                      </td>
                      <td className="num">
                        {line.shippedQuantity}/{line.quantity}
                      </td>
                      <td>
                        <input
                          className="field"
                          value={unshipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnshipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={line.shippedQuantity <= 0}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
        <h2 className="mb-3 text-base">销售报价单</h2>
        <p className="status-msg mt-0">
          DRAFT → 发送 → 接受后可转为 DRAFT 销售单（行价原样带入，不自动确认/预留）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesQuote}>
          <label>
            客户
            <select
              className="field"
              value={qtCustomerId}
              onChange={(e) => setQtCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            物料
            <select
              className="field"
              value={qtItemId}
              onChange={(e) => setQtItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量
            <input
              className="field"
              value={qtQty}
              onChange={(e) => setQtQty(e.target.value)}
              required
            />
          </label>
          <label>
            单价
            <input
              className="field"
              value={qtUnitPrice}
              onChange={(e) => setQtUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            备注
            <input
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
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>销售单</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const lineSummary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.quantity}@${line.unitPrice}`;
                  })
                  .join(', ');
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{customer ? customer.code : doc.customerId.slice(0, 8)}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{lineSummary || '—'}</td>
                    <td className="mono">
                      {doc.salesOrderId ? doc.salesOrderId.slice(0, 8) : '—'}
                    </td>
                    <td>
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">应收发票</h2>
        <p className="status-msg mt-0">
          仅已出货/部分出货销售单可开票；金额 = Σ(已出货数量 × 单价)；同一 SO 至多一张未取消发票。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesInvoice}>
          <label>
            销售单
            <select
              className="field"
              value={invSoId}
              onChange={(e) => setInvSoId(e.target.value)}
              required
            >
              <option value="">选择销售单</option>
              {invoiceableSos.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </option>
              ))}
            </select>
          </label>
          <label>
            备注
            <input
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
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>销售单</th>
                <th>状态</th>
                <th className="num">金额</th>
                <th className="num">已收</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const canPay =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(0, Number(doc.totalAmount) - Number(doc.paidAmount));
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{customer ? customer.code : doc.customerId.slice(0, 8)}</td>
                    <td className="mono">
                      {orderNumberById.get(doc.salesOrderId) ?? doc.salesOrderId.slice(0, 8)}
                    </td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="num">{doc.totalAmount}</td>
                    <td className="num">{doc.paidAmount}</td>
                    <td>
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
                        {doc.status === 'ISSUED' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesInvoiceAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canPay ? (
                          <>
                            <input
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">销售退货单</h2>
        <p className="status-msg mt-0">
          可独立创建或关联已出货销售单；确认锁仓后收货入库，不影响源单 shippedQuantity。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesReturn}>
          <label>
            客户
            <select
              className="field"
              value={srCustomerId}
              onChange={(e) => setSrCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            关联销售单（可选）
            <select
              className="field"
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
              <option value="">不关联</option>
              {returnableSos.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </option>
              ))}
            </select>
          </label>
          <label>
            物料
            <select
              className="field"
              value={srItemId}
              onChange={(e) => setSrItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量
            <input
              className="field"
              value={srQty}
              onChange={(e) => setSrQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <input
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
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>状态</th>
                <th>履约仓</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const wh = doc.warehouseId ? warehouseMap.get(doc.warehouseId) : undefined;
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.receivedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canConfirm = doc.status === 'DRAFT';
                const canReceive =
                  doc.status === 'CONFIRMED' || doc.status === 'PARTIALLY_RECEIVED';
                const canCancel =
                  (doc.status === 'DRAFT' || doc.status === 'CONFIRMED') &&
                  doc.lines.every((line) => line.receivedQuantity === 0);
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{customer ? customer.code : doc.customerId.slice(0, 8)}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{wh ? wh.code : doc.warehouseId ? doc.warehouseId.slice(0, 8) : '—'}</td>
                    <td>{summary || '—'}</td>
                    <td>
                      <div className="form-actions">
                        {canConfirm ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id || !shipWarehouseId}
                            onClick={() => void runSalesReturnAction(doc, 'confirm')}
                          >
                            确认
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
                        {canConfirm ? (
                          <Button
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'delete')}
                          >
                            删除
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {receivingReturnId ? (
          <form className="mt-4" onSubmit={onConfirmReceiveReturn}>
            <h3 className="mb-2 text-sm font-medium">
              退货收货 · {returns.find((row) => row.id === receivingReturnId)?.number}
            </h3>
            <div className="form-grid mb-3">
              <label className="min-w-40">
                库位
                <select
                  className="field"
                  value={returnBinId}
                  onChange={(e) => setReturnBinId(e.target.value)}
                >
                  <option value="">DEFAULT</option>
                  {shipBins.map((bin) => (
                    <option key={bin.id} value={bin.id}>
                      {bin.code}
                      {bin.isDefault ? ' · 默认' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-40">
                批次
                <input
                  className="field"
                  value={returnLotCode}
                  onChange={(e) => setReturnLotCode(e.target.value)}
                  placeholder="可选"
                  maxLength={64}
                />
              </label>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已收/应退</th>
                  <th className="num">本次</th>
                </tr>
              </thead>
              <tbody>
                {(returns.find((row) => row.id === receivingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  return (
                    <tr key={line.id}>
                      <td>{item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}</td>
                      <td className="num">
                        {line.receivedQuantity}/{line.quantity}
                      </td>
                      <td className="num">
                        <input
                          className="field"
                          value={srReceiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setSrReceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
        <h2 className="mb-3 text-base">贷项通知</h2>
        <p className="status-msg mt-0">
          已入库/部分入库退货可开贷项；金额 = Σ(已收数量 × 单价)；同一退货单至多一张未取消贷项；退款不改库存与原发票金额。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesCreditNote}>
          <label>
            销售退货单
            <select
              className="field"
              value={cnReturnId}
              onChange={(e) => setCnReturnId(e.target.value)}
              required
            >
              <option value="">选择退货单</option>
              {creditableReturns.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.number} · {doc.status}
                </option>
              ))}
            </select>
          </label>
          <label>
            备注
            <input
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
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>退货单</th>
                <th>状态</th>
                <th className="num">金额</th>
                <th className="num">已退</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {creditNotes.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const canRefund =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Number(doc.totalAmount) - Number(doc.paidAmount),
                );
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{customer ? customer.code : doc.customerId.slice(0, 8)}</td>
                    <td className="mono">
                      {returnNumberById.get(doc.salesReturnId) ??
                        doc.salesReturnId.slice(0, 8)}
                    </td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="num">{doc.totalAmount}</td>
                    <td className="num">{doc.paidAmount}</td>
                    <td>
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
                        {doc.status === 'ISSUED' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesCreditNoteAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canRefund ? (
                          <>
                            <input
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
