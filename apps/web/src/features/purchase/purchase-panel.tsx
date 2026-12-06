'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { InlineLoading } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import type {
  ItemDto,
  ListPurchaseOrdersQuery,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  PurchaseReturnDto,
  PurchaseRfqDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import {
  ApiError,
  inventoryApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  purchaseReturnApi,
  purchaseRfqApi,
  salesApi,
} from '../../lib/api';

const PO_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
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
    quantity: '10',
    unitPrice: '12.5',
  };
}

export function PurchasePanel() {
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterVendorId, setFilterVendorId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');
  const [receiveBinId, setReceiveBinId] = useState('');
  const [receiveLotCode, setReceiveLotCode] = useState('');
  const [receiveBins, setReceiveBins] = useState<
    import('@silky/contracts').WarehouseBinDto[]
  >([]);

  const [showDeletedVendors, setShowDeletedVendors] = useState(false);
  const [vendorCode, setVendorCode] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorContactName, setVendorContactName] = useState('');
  const [vendorContactPhone, setVendorContactPhone] = useState('');
  const [vendorContactEmail, setVendorContactEmail] = useState('');
  const [vendorAddress, setVendorAddress] = useState('');
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editVendorCode, setEditVendorCode] = useState('');
  const [editVendorName, setEditVendorName] = useState('');
  const [editVendorContactName, setEditVendorContactName] = useState('');
  const [editVendorContactPhone, setEditVendorContactPhone] = useState('');
  const [editVendorContactEmail, setEditVendorContactEmail] = useState('');
  const [editVendorAddress, setEditVendorAddress] = useState('');

  const [rfqs, setRfqs] = useState<PurchaseRfqDto[]>([]);
  const [rfqVendorId, setRfqVendorId] = useState('');
  const [rfqItemId, setRfqItemId] = useState('');
  const [rfqQty, setRfqQty] = useState('10');
  const [rfqUnitPrice, setRfqUnitPrice] = useState('12.5');
  const [rfqNotes, setRfqNotes] = useState('');

  const [poVendorId, setPoVendorId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});
  const [unreceivingOrderId, setUnreceivingOrderId] = useState<string | null>(null);
  const [unreceiveQtys, setUnreceiveQtys] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editVendorId, setEditVendorId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const [returns, setReturns] = useState<PurchaseReturnDto[]>([]);
  const [returnMeta, setReturnMeta] = useState<PageMeta | null>(null);
  const [prVendorId, setPrVendorId] = useState('');
  const [prSourcePoId, setPrSourcePoId] = useState('');
  const [prQty, setPrQty] = useState('1');
  const [prReason, setPrReason] = useState('');
  const [prItemId, setPrItemId] = useState('');
  const [postingReturnId, setPostingReturnId] = useState<string | null>(null);
  const [postQtys, setPostQtys] = useState<Record<string, string>>({});

  const [invoices, setInvoices] = useState<PurchaseInvoiceDto[]>([]);
  const [invPoId, setInvPoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const [debitNotes, setDebitNotes] = useState<PurchaseDebitNoteDto[]>([]);
  const [dnReturnId, setDnReturnId] = useState('');
  const [dnNotes, setDnNotes] = useState('');
  const [dnRefundAmounts, setDnRefundAmounts] = useState<Record<string, string>>({});
  const [salesOrderNumberById, setSalesOrderNumberById] = useState<Map<string, string>>(
    () => new Map(),
  );

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const receivablePos = useMemo(
    () =>
      orders.filter(
        (order) =>
          order.status === 'RECEIVED' ||
          order.status === 'PARTIALLY_RECEIVED' ||
          order.status === 'SUBMITTED',
      ),
    [orders],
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
        nextVendors,
        nextItems,
        nextWarehouses,
        pagedOrders,
        pagedRfqs,
        pagedReturns,
        pagedInvoices,
        pagedDebitNotes,
      ] = await Promise.all([
        purchaseApi.listVendors({ deletedOnly: showDeletedVendors || undefined }),
        inventoryApi.listItems(),
        inventoryApi.listWarehouses(),
        purchaseApi.listOrders({
          page: orderPage,
          pageSize: 20,
          status: orderStatus
            ? (orderStatus as NonNullable<ListPurchaseOrdersQuery['status']>)
            : undefined,
          number: orderNumber.trim() || undefined,
          vendorId: filterVendorId || undefined,
          from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
          to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
        }),
        purchaseRfqApi.list({ page: 1, pageSize: 20 }),
        purchaseReturnApi.list({ page: 1, pageSize: 20 }),
        purchaseInvoiceApi.list({ page: 1, pageSize: 20 }),
        purchaseDebitNoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setVendors(nextVendors);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setRfqs(pagedRfqs.items);
      setReturns(pagedReturns.items);
      setReturnMeta(pagedReturns.meta);
      setInvoices(pagedInvoices.items);
      setDebitNotes(pagedDebitNotes.items);
      const linkedSoIds = [
        ...new Set(
          pagedOrders.items
            .map((order) => order.salesOrderId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (linkedSoIds.length) {
        const soPage = await salesApi.listOrders({ page: 1, pageSize: 100 });
        const nextSoNumbers = new Map(
          soPage.items.map((order) => [order.id, order.number] as const),
        );
        setSalesOrderNumberById(nextSoNumbers);
      } else {
        setSalesOrderNumberById(new Map());
      }
      if (!poVendorId && nextVendors[0]) setPoVendorId(nextVendors[0].id);
      if (!rfqVendorId && nextVendors[0]) setRfqVendorId(nextVendors[0].id);
      if (!prVendorId && nextVendors[0]) setPrVendorId(nextVendors[0].id);
      if (
        !invPoId &&
        pagedOrders.items.find(
          (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
        )
      ) {
        const firstBillable = pagedOrders.items.find(
          (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
        );
        if (firstBillable) setInvPoId(firstBillable.id);
      }
      if (!dnReturnId) {
        const firstDebitable = pagedReturns.items.find(
          (doc) => doc.status === 'RETURNED' || doc.status === 'PARTIALLY_RETURNED',
        );
        if (firstDebitable) setDnReturnId(firstDebitable.id);
      }
      if (!prItemId) {
        const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
        if (firstActive) setPrItemId(firstActive.id);
      }
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      if (!rfqItemId && firstActive) setRfqItemId(firstActive.id);
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      if (!receiveWarehouseId && nextWarehouses[0]) setReceiveWarehouseId(nextWarehouses[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    filterFrom,
    filterTo,
    filterVendorId,
    invPoId,
    orderNumber,
    orderPage,
    orderStatus,
    poVendorId,
    prItemId,
    prVendorId,
    receiveWarehouseId,
    rfqItemId,
    rfqVendorId,
    showDeletedVendors,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!receiveWarehouseId) {
      setReceiveBins([]);
      return;
    }
    void (async () => {
      try {
        const bins = await inventoryApi.listWarehouseBins(receiveWarehouseId);
        setReceiveBins(bins);
        const def = bins.find((b) => b.isDefault) ?? bins[0];
        if (def && (!receiveBinId || !bins.some((b) => b.id === receiveBinId))) {
          setReceiveBinId(def.id);
        }
      } catch {
        setReceiveBins([]);
      }
    })();
  }, [receiveWarehouseId, receiveBinId]);

  function startEditVendor(vendor: VendorDto) {
    setEditingVendorId(vendor.id);
    setEditVendorCode(vendor.code);
    setEditVendorName(vendor.name);
    setEditVendorContactName(vendor.contactName ?? '');
    setEditVendorContactPhone(vendor.contactPhone ?? '');
    setEditVendorContactEmail(vendor.contactEmail ?? '');
    setEditVendorAddress(vendor.address ?? '');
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

  function startReceive(order: PurchaseOrderDto) {
    if (order.warehouseId) {
      setReceiveWarehouseId(order.warehouseId);
    }
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      const remaining = Math.max(0, line.quantity - line.receivedQuantity);
      qtys[line.id] = String(remaining);
    }
    setReceivingOrderId(order.id);
    setReceiveQtys(qtys);
    setUnreceivingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startUnreceive(order: PurchaseOrderDto) {
    if (order.warehouseId) {
      setReceiveWarehouseId(order.warehouseId);
    }
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      qtys[line.id] = String(Math.max(0, line.receivedQuantity));
    }
    setUnreceivingOrderId(order.id);
    setUnreceiveQtys(qtys);
    setReceivingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startEditOrder(order: PurchaseOrderDto) {
    setEditingOrderId(order.id);
    setEditVendorId(order.vendorId);
    setEditLines(
      order.lines.map((line) => ({
        key: line.id,
        itemId: line.itemId,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setReceivingOrderId(null);
    setUnreceivingOrderId(null);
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

  async function onCreateVendor(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.createVendor({
        code: vendorCode.trim(),
        name: vendorName.trim(),
        contactName: vendorContactName.trim() || undefined,
        contactPhone: vendorContactPhone.trim() || undefined,
        contactEmail: vendorContactEmail.trim() || undefined,
        address: vendorAddress.trim() || undefined,
      });
      setVendorCode('');
      setVendorName('');
      setVendorContactName('');
      setVendorContactPhone('');
      setVendorContactEmail('');
      setVendorAddress('');
      setMessage('供应商已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateVendor(event: SubmitEvent) {
    event.preventDefault();
    if (!editingVendorId) return;
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.updateVendor(editingVendorId, {
        code: editVendorCode.trim(),
        name: editVendorName.trim(),
        contactName: editVendorContactName.trim() || null,
        contactPhone: editVendorContactPhone.trim() || null,
        contactEmail: editVendorContactEmail.trim() || null,
        address: editVendorAddress.trim() || null,
      });
      setEditingVendorId(null);
      setMessage('供应商已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreVendor(vendor: VendorDto) {
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.restoreVendor(vendor.id);
      setMessage('供应商已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteVendor(vendor: VendorDto) {
    if (!window.confirm(`确认删除供应商 ${vendor.code}？有未结采购单时会被拒绝。`)) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.deleteVendor(vendor.id);
      if (editingVendorId === vendor.id) setEditingVendorId(null);
      setMessage('供应商已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreatePurchaseRfq(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(rfqQty);
    const unitPrice = Number(rfqUnitPrice);
    if (
      !rfqVendorId ||
      !rfqItemId ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0
    ) {
      setError('请选择供应商、物料并填写正数数量与非负单价');
      return;
    }
    setBusyId('create-rfq');
    try {
      const created = await purchaseRfqApi.create({
        vendorId: rfqVendorId,
        notes: rfqNotes.trim() || undefined,
        lines: [{ itemId: rfqItemId, quantity: qty, unitPrice }],
      });
      setMessage(`询价单 ${created.number} 已创建（DRAFT）`);
      setRfqNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseRfqAction(
    doc: PurchaseRfqDto,
    action: 'send' | 'accept' | 'reject' | 'cancel' | 'convert' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await purchaseRfqApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'send') {
        await purchaseRfqApi.send(doc.id);
        setMessage(`${doc.number} 已发送`);
      } else if (action === 'accept') {
        await purchaseRfqApi.accept(doc.id);
        setMessage(`${doc.number} 已接受`);
      } else if (action === 'reject') {
        await purchaseRfqApi.reject(doc.id);
        setMessage(`${doc.number} 已拒绝`);
      } else if (action === 'cancel') {
        await purchaseRfqApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      } else {
        const result = await purchaseRfqApi.convert(doc.id);
        setMessage(
          `${doc.number} 已转采购单 ${result.purchaseOrder.number}（DRAFT，价格已带入）`,
        );
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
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
      await purchaseApi.createOrder({
        vendorId: poVendorId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      setMessage('采购单已创建（DRAFT）');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function runOrderAction(order: PurchaseOrderDto, action: 'submit' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(`确认删除草稿 ${order.number}？`);
      if (!ok) return;
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await purchaseApi.submitOrder(order.id);
        setMessage(`${order.number} 已提交`);
      } else if (action === 'cancel') {
        await purchaseApi.cancelOrder(order.id);
        setMessage(`${order.number} 已取消`);
      } else {
        await purchaseApi.deleteOrder(order.id);
        setMessage(`${order.number} 已删除`);
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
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
      const updated = await purchaseApi.updateOrder(editingOrderId, {
        vendorId: editVendorId,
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

  async function onConfirmReceive(event: SubmitEvent) {
    event.preventDefault();
    if (!receivingOrderId) return;
    const order = orders.find((row) => row.id === receivingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(receiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的收货数量');
      return;
    }
    if (!receiveWarehouseId) {
      setError('请选择收货仓库');
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.receiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        binId: receiveBinId || undefined,
        lotCode: receiveLotCode.trim() || undefined,
        lines,
      });
      setReceivingOrderId(null);
      setReceiveQtys({});
      setMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? `${order.number} 部分收货`
          : `${order.number} 已收货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnreceive(event: SubmitEvent) {
    event.preventDefault();
    if (!unreceivingOrderId) return;
    const order = orders.find((row) => row.id === unreceivingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(unreceiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的冲回数量');
      return;
    }
    if (!receiveWarehouseId) {
      setError('请选择冲回仓库');
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.unreceiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setUnreceivingOrderId(null);
      setUnreceiveQtys({});
      setMessage(
        updated.status === 'SUBMITTED'
          ? `${order.number} 已全部冲回收货`
          : `${order.number} 已冲回部分收货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const receivingOrder = orders.find((order) => order.id === receivingOrderId) ?? null;
  const unreceivingOrder = orders.find((order) => order.id === unreceivingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;

  async function onCreatePurchaseInvoice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!invPoId) {
      setError('请选择已收货采购单');
      return;
    }
    setBusyId('create-pinv');
    try {
      const created = await purchaseInvoiceApi.create({
        purchaseOrderId: invPoId,
        notes: invNotes.trim() || undefined,
      });
      setMessage(`采购账单 ${created.number} 已创建（DRAFT）`);
      setInvNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseInvoiceAction(
    doc: PurchaseInvoiceDto,
    action: 'issue' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await purchaseInvoiceApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'issue') {
        const issued = await purchaseInvoiceApi.issue(doc.id);
        setMessage(`${issued.number} 已开票，金额 ${issued.totalAmount}`);
      } else {
        await purchaseInvoiceApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchasePayment(doc: PurchaseInvoiceDto) {
    setError(null);
    setMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('请填写正数付款金额');
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const updated = await purchaseInvoiceApi.recordPayment(doc.id, { amount });
      setMessage(
        `${updated.number} 已付款 ${amount}，累计 ${updated.paidAmount}/${updated.totalAmount}（${updated.status}）`,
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

  async function onCreatePurchaseDebitNote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!dnReturnId) {
      setError('请选择已过账采购退货单');
      return;
    }
    setBusyId('create-dn');
    try {
      const created = await purchaseDebitNoteApi.create({
        purchaseReturnId: dnReturnId,
        notes: dnNotes.trim() || undefined,
      });
      setMessage(`借项通知 ${created.number} 已创建（DRAFT）`);
      setDnNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseDebitNoteAction(
    doc: PurchaseDebitNoteDto,
    action: 'issue' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await purchaseDebitNoteApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'issue') {
        const issued = await purchaseDebitNoteApi.issue(doc.id);
        setMessage(`${issued.number} 已签发，金额 ${issued.totalAmount}`);
      } else {
        await purchaseDebitNoteApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchaseDebitRefund(doc: PurchaseDebitNoteDto) {
    setError(null);
    setMessage(null);
    const amount = Number(dnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('请填写正数冲账金额');
      return;
    }
    setBusyId(`dn-pay-${doc.id}`);
    try {
      const updated = await purchaseDebitNoteApi.recordPayment(doc.id, { amount });
      setMessage(
        `${updated.number} 已冲账 ${amount}，累计 ${updated.paidAmount}/${updated.totalAmount}（${updated.status}）`,
      );
      setDnRefundAmounts((prev) => {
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

  async function onCreateReturn(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(prQty);
    if (!prVendorId || !prItemId || !Number.isFinite(qty) || qty <= 0) {
      setError('请选择供应商、物料并填写正数退货数量');
      return;
    }
    setBusyId('create-pr');
    try {
      const sourcePo = prSourcePoId
        ? orders.find((order) => order.id === prSourcePoId)
        : undefined;
      const sourceLine = sourcePo?.lines.find((line) => line.itemId === prItemId);
      const created = await purchaseReturnApi.create({
        vendorId: prVendorId,
        purchaseOrderId: prSourcePoId || undefined,
        reason: prReason.trim() || undefined,
        lines: [
          {
            itemId: prItemId,
            quantity: qty,
            unitPrice: sourceLine ? sourceLine.unitPrice : 0,
            purchaseOrderLineId: sourceLine?.id,
          },
        ],
      });
      setMessage(`退货单 ${created.number} 已创建（DRAFT）`);
      setPrQty('1');
      setPrReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runReturnAction(
    doc: PurchaseReturnDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await purchaseReturnApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'submit') {
        await purchaseReturnApi.submit(doc.id);
        setMessage(`${doc.number} 已提交`);
      } else {
        await purchaseReturnApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function startPostReturn(doc: PurchaseReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.quantity - line.returnedQuantity));
    }
    setPostingReturnId(doc.id);
    setPostQtys(qtys);
    if (doc.warehouseId) setReceiveWarehouseId(doc.warehouseId);
  }

  async function onConfirmPostReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!postingReturnId) return;
    const doc = returns.find((row) => row.id === postingReturnId);
    if (!doc) return;
    const lines = doc.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(postQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);
    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的退货数量');
      return;
    }
    if (!receiveWarehouseId) {
      setError('请选择仓库');
      return;
    }
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseReturnApi.postReturn(doc.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setPostingReturnId(null);
      setPostQtys({});
      setMessage(
        updated.status === 'PARTIALLY_RETURNED'
          ? `${doc.number} 部分退货出库`
          : `${doc.number} 已退货出库`,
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
      <h1>采购</h1>
      <p>
        多行草稿采购单可编辑明细；提交后可按行数量部分收货入库。由销售缺料生成的 PO
        会显示关联销售单号。退货单独立记账，不改采购单已收数量。
      </p>
      <StatusBanner error={error} message={message} />

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">供应商</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedVendors}
              onChange={(e) => setShowDeletedVendors(e.target.checked)}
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
            {vendors.map((vendor) => (
              <tr key={vendor.id}>
                <td className="mono">{vendor.code}</td>
                <td>{vendor.name}</td>
                <td>{vendor.contactName ?? '—'}</td>
                <td>{vendor.contactPhone ?? '—'}</td>
                <td>{vendor.address ?? '—'}</td>
                <td className="flex flex-wrap gap-2">
                  {showDeletedVendors ? (
                    <Button variant="secondary" onClick={() => void onRestoreVendor(vendor)}>
                      恢复
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={() => startEditVendor(vendor)}>
                        编辑
                      </Button>
                      <Button variant="ghost" onClick={() => void onDeleteVendor(vendor)}>
                        删除
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showDeletedVendors ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateVendor}>
          <label>
            编码
            <input
              className="field"
              value={vendorCode}
              onChange={(e) => setVendorCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
              className="field"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              required
            />
          </label>
          <label>
            联系人
            <input
              className="field"
              value={vendorContactName}
              onChange={(e) => setVendorContactName(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            电话
            <input
              className="field"
              value={vendorContactPhone}
              onChange={(e) => setVendorContactPhone(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            邮箱
            <input
              className="field"
              value={vendorContactEmail}
              onChange={(e) => setVendorContactEmail(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            地址
            <input
              className="field"
              value={vendorAddress}
              onChange={(e) => setVendorAddress(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建供应商</Button>
          </div>
        </form>
        {editingVendorId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateVendor}>
            <label>
              编码
              <input
                className="field"
                value={editVendorCode}
                onChange={(e) => setEditVendorCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editVendorName}
                onChange={(e) => setEditVendorName(e.target.value)}
                required
              />
            </label>
            <label>
              联系人
              <input
                className="field"
                value={editVendorContactName}
                onChange={(e) => setEditVendorContactName(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              电话
              <input
                className="field"
                value={editVendorContactPhone}
                onChange={(e) => setEditVendorContactPhone(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              邮箱
              <input
                className="field"
                value={editVendorContactEmail}
                onChange={(e) => setEditVendorContactEmail(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              地址
              <input
                className="field"
                value={editVendorAddress}
                onChange={(e) => setEditVendorAddress(e.target.value)}
                placeholder="可选"
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存供应商</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingVendorId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">采购询价单</h2>
        <p className="status-msg mt-0">
          DRAFT → 发送 → 接受后可转为 DRAFT 采购单（行价原样带入，不自动提交/收货）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseRfq}>
          <label>
            供应商
            <select
              className="field"
              value={rfqVendorId}
              onChange={(e) => setRfqVendorId(e.target.value)}
              required
            >
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            物料
            <select
              className="field"
              value={rfqItemId}
              onChange={(e) => setRfqItemId(e.target.value)}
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
              value={rfqQty}
              onChange={(e) => setRfqQty(e.target.value)}
              required
            />
          </label>
          <label>
            单价
            <input
              className="field"
              value={rfqUnitPrice}
              onChange={(e) => setRfqUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            备注
            <input
              className="field"
              value={rfqNotes}
              onChange={(e) => setRfqNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-rfq'}>
              新建询价
            </Button>
          </div>
        </form>

        {rfqs.length === 0 ? (
          <p className="status-msg">暂无询价单</p>
        ) : (
          <table className="table mb-6">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>采购单</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rfqs.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const lineSummary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.quantity}@${line.unitPrice}`;
                  })
                  .join(', ');
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{lineSummary || '—'}</td>
                    <td className="mono">
                      {doc.purchaseOrderId
                        ? (orderNumberById.get(doc.purchaseOrderId) ??
                          doc.purchaseOrderId.slice(0, 8))
                        : '—'}
                    </td>
                    <td>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'send')}
                            >
                              发送
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'SENT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'accept')}
                            >
                              接受
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'reject')}
                            >
                              拒绝
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ACCEPTED' && !doc.purchaseOrderId ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseRfqAction(doc, 'convert')}
                          >
                            转采购单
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
        <h2 className="mb-3 text-base">新建采购单</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            供应商
            <select
              className="field"
              value={poVendorId}
              onChange={(e) => setPoVendorId(e.target.value)}
              required
            >
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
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
          <h2 className="m-0 text-base">采购单</h2>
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
              供应商
              <select
                className="field"
                value={filterVendorId}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterVendorId(e.target.value);
                }}
              >
                <option value="">全部</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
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
                {PO_STATUSES.map((status) => (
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
              收货仓库
              <select
                className="field"
                value={receiveWarehouseId}
                onChange={(e) => {
                  setReceiveWarehouseId(e.target.value);
                  setReceiveBinId('');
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
              库位
              <select
                className="field"
                value={receiveBinId}
                onChange={(e) => setReceiveBinId(e.target.value)}
              >
                <option value="">DEFAULT</option>
                {receiveBins.map((bin) => (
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
                value={receiveLotCode}
                onChange={(e) => setReceiveLotCode(e.target.value)}
                placeholder="可选"
                maxLength={64}
              />
            </label>
          </div>
        </div>
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : orders.length === 0 ? (
          <p className="status-msg">暂无采购单</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>关联 SO</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const vendor = vendorMap.get(order.vendorId);
                const lineSummary = order.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.receivedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = order.status === 'DRAFT';
                const canEdit = order.status === 'DRAFT';
                const canCancel = order.status === 'DRAFT' || order.status === 'SUBMITTED';
                const canReceive =
                  order.status === 'SUBMITTED' || order.status === 'PARTIALLY_RECEIVED';
                const canUnreceive = order.lines.some((line) => line.receivedQuantity > 0);
                const linkedSoLabel = order.salesOrderId
                  ? (salesOrderNumberById.get(order.salesOrderId) ??
                    order.salesOrderId.slice(0, 8))
                  : '—';
                return (
                  <tr key={order.id}>
                    <td className="mono">{order.number}</td>
                    <td>{vendor ? `${vendor.code}` : order.vendorId.slice(0, 8)}</td>
                    <td className="mono">{linkedSoLabel}</td>
                    <td><StatusBadge status={order.status} /></td>
                    <td>{lineSummary || '—'}</td>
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
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'submit')}
                          >
                            提交
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            disabled={busyId === order.id || !receiveWarehouseId}
                            onClick={() => startReceive(order)}
                          >
                            收货
                          </Button>
                        ) : null}
                        {canUnreceive ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !receiveWarehouseId}
                            onClick={() => startUnreceive(order)}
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

        {editingOrder ? (
          <form onSubmit={(e) => void onUpdateOrder(e)} className="mt-4">
            <h3>
              编辑草稿 — <span className="mono">{editingOrder.number}</span>
            </h3>
            <label>
              供应商
              <select
                className="field"
                value={editVendorId}
                onChange={(e) => setEditVendorId(e.target.value)}
                required
              >
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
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

        {receivingOrder ? (
          <form onSubmit={(e) => void onConfirmReceive(e)} className="mt-4">
            <h3>
              部分收货 — <span className="mono">{receivingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0" >
              本次数量默认剩余量；填 0 表示本轮不收该行。
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已收/订购</th>
                  <th className="num">剩余</th>
                  <th>本次收货</th>
                </tr>
              </thead>
              <tbody>
                {receivingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.receivedQuantity);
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
                        {line.receivedQuantity}/{line.quantity}
                      </td>
                      <td className="num">{remaining}</td>
                      <td>
                        <input
                          className="field"
                          value={receiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setReceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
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
              <Button type="submit" disabled={busyId === receivingOrder.id}>
                {busyId === receivingOrder.id ? '收货中…' : '确认收货'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === receivingOrder.id}
                onClick={() => {
                  setReceivingOrderId(null);
                  setReceiveQtys({});
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {unreceivingOrder ? (
          <form onSubmit={(e) => void onConfirmUnreceive(e)} className="mt-4">
            <h3>
              冲回收货 — <span className="mono">{unreceivingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0">
              本次数量默认已收量；填 0 表示本轮不冲回该行。冲回仓库须有足够库存。
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已收/订购</th>
                  <th>本次冲回</th>
                </tr>
              </thead>
              <tbody>
                {unreceivingOrder.lines.map((line) => {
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
                        {line.receivedQuantity}/{line.quantity}
                      </td>
                      <td>
                        <input
                          className="field"
                          value={unreceiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnreceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={line.receivedQuantity <= 0}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === unreceivingOrder.id}>
                {busyId === unreceivingOrder.id ? '冲回中…' : '确认冲回'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === unreceivingOrder.id}
                onClick={() => {
                  setUnreceivingOrderId(null);
                  setUnreceiveQtys({});
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">应付账单</h2>
        <p className="status-msg mt-0">
          仅已收货/部分收货采购单可开账；金额 = Σ(已收货数量 × 单价)；同一 PO 至多一张未取消账单。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseInvoice}>
          <label>
            采购单
            <select
              className="field"
              value={invPoId}
              onChange={(e) => setInvPoId(e.target.value)}
              required
            >
              <option value="">选择采购单</option>
              {billablePos.map((order) => (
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
            <Button type="submit" disabled={busyId === 'create-pinv'}>
              新建账单草稿
            </Button>
          </div>
        </form>

        {invoices.length === 0 ? (
          <p className="status-msg">暂无采购账单</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>采购单</th>
                <th>状态</th>
                <th className="num">金额</th>
                <th className="num">已付</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const canPay =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(0, Number(doc.totalAmount) - Number(doc.paidAmount));
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</td>
                    <td className="mono">
                      {orderNumberById.get(doc.purchaseOrderId) ??
                        doc.purchaseOrderId.slice(0, 8)}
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
                              onClick={() => void runPurchaseInvoiceAction(doc, 'issue')}
                            >
                              开票
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ISSUED' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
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
                              placeholder="付款"
                            />
                            <Button
                              disabled={busyId === `pay-${doc.id}`}
                              onClick={() => void onRecordPurchasePayment(doc)}
                            >
                              付款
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
        <h2 className="mb-3 text-base">采购退货单</h2>
        <p className="status-msg mt-0">
          可独立创建或关联已收货采购单；过账出库，不影响源单 receivedQuantity。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateReturn}>
          <label>
            供应商
            <select
              className="field"
              value={prVendorId}
              onChange={(e) => setPrVendorId(e.target.value)}
              required
            >
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            关联采购单（可选）
            <select
              className="field"
              value={prSourcePoId}
              onChange={(e) => {
                const id = e.target.value;
                setPrSourcePoId(id);
                const po = orders.find((row) => row.id === id);
                if (po) {
                  setPrVendorId(po.vendorId);
                  const line = po.lines.find((row) => row.receivedQuantity > 0) ?? po.lines[0];
                  if (line) {
                    setPrItemId(line.itemId);
                    setPrQty(String(Math.max(1, line.receivedQuantity)));
                  }
                }
              }}
            >
              <option value="">不关联</option>
              {receivablePos.map((order) => (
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
              value={prItemId}
              onChange={(e) => setPrItemId(e.target.value)}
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
              value={prQty}
              onChange={(e) => setPrQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <input
              className="field"
              value={prReason}
              onChange={(e) => setPrReason(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-pr'}>
              新建退货单
            </Button>
          </div>
        </form>

        {returns.length === 0 ? (
          <p className="status-msg">暂无退货单{returnMeta ? `（共 ${returnMeta.total}）` : ''}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.returnedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = doc.status === 'DRAFT';
                const canPost =
                  doc.status === 'SUBMITTED' || doc.status === 'PARTIALLY_RETURNED';
                const canCancel =
                  (doc.status === 'DRAFT' || doc.status === 'SUBMITTED') &&
                  doc.lines.every((line) => line.returnedQuantity === 0);
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{summary || '—'}</td>
                    <td>
                      <div className="form-actions">
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'submit')}
                          >
                            提交
                          </Button>
                        ) : null}
                        {canPost ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => startPostReturn(doc)}
                          >
                            退货出库
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'delete')}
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

        {postingReturnId ? (
          <form className="mt-4" onSubmit={onConfirmPostReturn}>
            <h3 className="mb-2 text-sm font-medium">
              退货出库 · {returns.find((row) => row.id === postingReturnId)?.number}
            </h3>
            <label className="mb-3 block max-w-55">
              仓库
              <select
                className="field"
                value={receiveWarehouseId}
                disabled={Boolean(
                  returns.find((row) => row.id === postingReturnId)?.warehouseId,
                )}
                onChange={(e) => setReceiveWarehouseId(e.target.value)}
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已退/应退</th>
                  <th className="num">本次</th>
                </tr>
              </thead>
              <tbody>
                {(returns.find((row) => row.id === postingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  return (
                    <tr key={line.id}>
                      <td>{item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}</td>
                      <td className="num">
                        {line.returnedQuantity}/{line.quantity}
                      </td>
                      <td className="num">
                        <input
                          className="field"
                          value={postQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setPostQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === postingReturnId}>
                确认出库
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPostingReturnId(null);
                  setPostQtys({});
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">借项通知</h2>
        <p className="status-msg mt-0">
          已退货/部分退货采购退货单可开借项；金额 = Σ(已退数量 × 单价)；同一退货单至多一张未取消借项；冲账不改库存与原账单金额。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseDebitNote}>
          <label>
            采购退货单
            <select
              className="field"
              value={dnReturnId}
              onChange={(e) => setDnReturnId(e.target.value)}
              required
            >
              <option value="">选择退货单</option>
              {debitableReturns.map((doc) => (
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
              value={dnNotes}
              onChange={(e) => setDnNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-dn'}>
              新建借项草稿
            </Button>
          </div>
        </form>

        {debitNotes.length === 0 ? (
          <p className="status-msg">暂无借项通知</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>退货单</th>
                <th>状态</th>
                <th className="num">金额</th>
                <th className="num">已冲</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {debitNotes.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const canRefund =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Number(doc.totalAmount) - Number(doc.paidAmount),
                );
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</td>
                    <td className="mono">
                      {returnNumberById.get(doc.purchaseReturnId) ??
                        doc.purchaseReturnId.slice(0, 8)}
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
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'issue')}
                            >
                              签发
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ISSUED' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canRefund ? (
                          <>
                            <input
                              className="field max-w-28"
                              value={dnRefundAmounts[doc.id] ?? String(openBalance || '')}
                              onChange={(e) =>
                                setDnRefundAmounts((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                              placeholder="冲账"
                            />
                            <Button
                              disabled={busyId === `dn-pay-${doc.id}`}
                              onClick={() => void onRecordPurchaseDebitRefund(doc)}
                            >
                              冲账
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
