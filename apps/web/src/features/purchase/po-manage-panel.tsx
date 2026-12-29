'use client';

import { useEffect, useMemo, useState, type SubmitEvent } from 'react';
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
  Textarea,
} from '@silky/ui';
import type {
  ItemDto,
  PageMeta,
  PurchaseOrderDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { TableSkeleton } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import { inventoryApi, purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';
import { newDraftLine, PO_STATUSES, type DraftLine } from './purchase-helpers';

type PoManagePanelProps = {
  orders: PurchaseOrderDto[];
  orderMeta: PageMeta | null;
  orderPage: number;
  orderStatus: string;
  orderNumber: string;
  filterVendorId: string;
  filterFrom: string;
  filterTo: string;
  vendors: VendorDto[];
  items: ItemDto[];
  fulfillmentWarehouses: WarehouseDto[];
  salesOrderNumberById: Map<string, string>;
  loading: boolean;
  ordersLoading: boolean;
  hasLoaded: boolean;
  onOrderPageChange: (updater: number | ((page: number) => number)) => void;
  onOrderStatusChange: (value: string) => void;
  onOrderNumberChange: (value: string) => void;
  onFilterVendorIdChange: (value: string) => void;
  onFilterFromChange: (value: string) => void;
  onFilterToChange: (value: string) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function PoManagePanel({
  orders,
  orderMeta,
  orderPage,
  orderStatus,
  orderNumber,
  filterVendorId,
  filterFrom,
  filterTo,
  vendors,
  items,
  fulfillmentWarehouses,
  salesOrderNumberById,
  loading,
  ordersLoading,
  hasLoaded,
  onOrderPageChange,
  onOrderStatusChange,
  onOrderNumberChange,
  onFilterVendorIdChange,
  onFilterFromChange,
  onFilterToChange,
  onRefresh,
  onMessage,
  onError,
}: PoManagePanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');
  const [receiveBinId, setReceiveBinId] = useState('');
  const [receiveLotCode, setReceiveLotCode] = useState('');
  const [receiveFreightAmount, setReceiveFreightAmount] = useState('0');
  const [receiveOtherCostAmount, setReceiveOtherCostAmount] = useState('0');
  const [receiveAllocationBasis, setReceiveAllocationBasis] = useState<'VALUE' | 'QUANTITY'>(
    'VALUE',
  );
  const [receiveBins, setReceiveBins] = useState<WarehouseBinDto[]>([]);

  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});
  const [receiveSerials, setReceiveSerials] = useState<Record<string, string>>({});
  const [unreceivingOrderId, setUnreceivingOrderId] = useState<string | null>(null);
  const [unreceiveQtys, setUnreceiveQtys] = useState<Record<string, string>>({});
  const [unreceiveSerials, setUnreceiveSerials] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editVendorId, setEditVendorId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  const receivingOrder = orders.find((order) => order.id === receivingOrderId) ?? null;
  const unreceivingOrder = orders.find((order) => order.id === unreceivingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;

  useEffect(() => {
    setReceiveWarehouseId((value) => value || fulfillmentWarehouses[0]?.id || '');
  }, [fulfillmentWarehouses]);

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
    setReceiveSerials({});
    setReceiveFreightAmount('0');
    setReceiveOtherCostAmount('0');
    setReceiveAllocationBasis('VALUE');
    setUnreceivingOrderId(null);
    setEditingOrderId(null);
    onError(null);
    onMessage(null);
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
    setUnreceiveSerials({});
    setReceivingOrderId(null);
    setEditingOrderId(null);
    onError(null);
    onMessage(null);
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
    onError(null);
    onMessage(null);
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

  async function runOrderAction(order: PurchaseOrderDto, action: 'submit' | 'cancel' | 'delete') {
    onError(null);
    onMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(t('inventory.confirmDeleteDraft', { number: order.number }));
      if (!ok) return;
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await purchaseApi.submitOrder(order.id);
        onMessage(t('purchase.po.submitted', { number: order.number }));
      } else if (action === 'cancel') {
        await purchaseApi.cancelOrder(order.id);
        onMessage(t('inventory.docCancelled', { number: order.number }));
      } else {
        await purchaseApi.deleteOrder(order.id);
        onMessage(t('inventory.docDeleted', { number: order.number }));
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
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
      onError(t('purchase.po.linesInvalid'));
      return;
    }
    setBusyId(editingOrderId);
    onError(null);
    onMessage(null);
    try {
      const updated = await purchaseApi.updateOrder(editingOrderId, {
        vendorId: editVendorId,
        lines,
      });
      setEditingOrderId(null);
      setEditLines([]);
      onMessage(t('purchase.po.draftUpdated', { number: updated.number }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmReceive(event: SubmitEvent) {
    event.preventDefault();
    if (!receivingOrderId) return;
    const order = orders.find((row) => row.id === receivingOrderId);
    if (!order) return;

    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of order.lines) {
      const quantity = Number(receiveQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(receiveSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity });
      }
    }

    if (lines.length === 0) {
      onError(t('purchase.receive.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      onError(t('purchase.receive.warehouseRequired'));
      return;
    }
    const freightAmount = Number(receiveFreightAmount.trim() || '0');
    const otherCostAmount = Number(receiveOtherCostAmount.trim() || '0');
    if (!Number.isFinite(freightAmount) || freightAmount < 0) {
      onError(
        t('purchase.receive.landedCostInvalid', { field: t('purchase.receive.freightAmount') }),
      );
      return;
    }
    if (!Number.isFinite(otherCostAmount) || otherCostAmount < 0) {
      onError(
        t('purchase.receive.landedCostInvalid', { field: t('purchase.receive.otherCostAmount') }),
      );
      return;
    }

    setBusyId(order.id);
    onError(null);
    onMessage(null);
    try {
      const updated = await purchaseApi.receiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        binId: receiveBinId || undefined,
        lotCode: receiveLotCode.trim() || undefined,
        freightAmount,
        otherCostAmount,
        landedCostAllocation: receiveAllocationBasis,
        lines,
      });
      setReceivingOrderId(null);
      setReceiveQtys({});
      setReceiveSerials({});
      setReceiveFreightAmount('0');
      setReceiveOtherCostAmount('0');
      setReceiveAllocationBasis('VALUE');
      onMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? t('purchase.receive.partial', { number: order.number })
          : t('purchase.receive.done', { number: order.number }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnreceive(event: SubmitEvent) {
    event.preventDefault();
    if (!unreceivingOrderId) return;
    const order = orders.find((row) => row.id === unreceivingOrderId);
    if (!order) return;

    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of order.lines) {
      const quantity = Number(unreceiveQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(unreceiveSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity });
      }
    }

    if (lines.length === 0) {
      onError(t('purchase.unreceive.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      onError(t('purchase.unreceive.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    onError(null);
    onMessage(null);
    try {
      const updated = await purchaseApi.unreceiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setUnreceivingOrderId(null);
      setUnreceiveQtys({});
      setUnreceiveSerials({});
      onMessage(
        updated.status === 'SUBMITTED'
          ? t('purchase.unreceive.full', { number: order.number })
          : t('purchase.unreceive.partial', { number: order.number }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar items-end">
        <h2>{t('purchase.po.title')}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-40">
            {t('inventory.docNumber')}
            <Input
              name="orderNumber"
              value={orderNumber}
              onChange={(e) => {
                onOrderPageChange(1);
                onOrderNumberChange(e.target.value);
              }}
              placeholder={t('common.fuzzyMatch')}
            />
          </label>
          <label className="min-w-40">
            {t('inventory.vendor')}
            <NativeSelect
              name="filterVendorId"
              className="w-full"
              value={filterVendorId}
              onChange={(e) => {
                onOrderPageChange(1);
                onFilterVendorIdChange(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {vendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="min-w-40">
            {t('common.status')}
            <NativeSelect
              name="orderStatus"
              className="w-full"
              value={orderStatus}
              onChange={(e) => {
                onOrderPageChange(1);
                onOrderStatusChange(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {PO_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="min-w-36">
            {t('common.from')}
            <Input
              name="filterFrom"
              type="date"
              value={filterFrom}
              onChange={(e) => {
                onOrderPageChange(1);
                onFilterFromChange(e.target.value);
              }}
            />
          </label>
          <label className="min-w-36">
            {t('common.to')}
            <Input
              name="filterTo"
              type="date"
              value={filterTo}
              onChange={(e) => {
                onOrderPageChange(1);
                onFilterToChange(e.target.value);
              }}
            />
          </label>
          <label className="min-w-55">
            {t('purchase.receive.warehouse')}
            <NativeSelect
              name="receiveWarehouseId"
              className="w-full"
              value={receiveWarehouseId}
              onChange={(e) => {
                setReceiveWarehouseId(e.target.value);
                setReceiveBinId('');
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
            {t('inventory.bin')}
            <NativeSelect
              name="receiveBinId"
              className="w-full"
              value={receiveBinId}
              onChange={(e) => setReceiveBinId(e.target.value)}
            >
              <NativeSelectOption value="">DEFAULT</NativeSelectOption>
              {receiveBins.map((bin) => (
                <NativeSelectOption key={bin.id} value={bin.id}>
                  {bin.code}
                  {bin.isDefault ? t('inventory.bins.defaultSuffix') : ''}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="min-w-40">
            {t('inventory.lot')}
            <Input
              name="receiveLotCode"
              value={receiveLotCode}
              onChange={(e) => setReceiveLotCode(e.target.value)}
              placeholder={t('common.optional')}
              maxLength={64}
            />
          </label>
        </div>
      </div>
      {loading && !hasLoaded && orders.length === 0 ? (
        <TableSkeleton />
      ) : orders.length === 0 ? (
        <p className="status-msg">{t('purchase.po.empty')}</p>
      ) : (
        <Table className={loading ? 'table table-busy' : 'table'}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('inventory.vendor')}</TableHead>
              <TableHead>{t('purchase.po.linkedSo')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('inventory.lineSummary')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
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
              const canCancel =
                order.status === 'DRAFT' ||
                order.status === 'PENDING_APPROVAL' ||
                order.status === 'SUBMITTED';
              const canReceive =
                order.status === 'SUBMITTED' || order.status === 'PARTIALLY_RECEIVED';
              const canUnreceive = order.lines.some((line) => line.receivedQuantity > 0);
              const linkedSoLabel = order.salesOrderId
                ? (salesOrderNumberById.get(order.salesOrderId) ?? order.salesOrderId.slice(0, 8))
                : '—';
              return (
                <TableRow key={order.id}>
                  <TableCell className="mono">{order.number}</TableCell>
                  <TableCell>{vendor ? `${vendor.code}` : order.vendorId.slice(0, 8)}</TableCell>
                  <TableCell className="mono">{linkedSoLabel}</TableCell>
                  <TableCell>
                    <StatusBadge status={order.status} />
                  </TableCell>
                  <TableCell>{lineSummary || '—'}</TableCell>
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
                          variant="secondary"
                          disabled={busyId === order.id}
                          onClick={() => void runOrderAction(order, 'delete')}
                        >
                          {t('common.delete')}
                        </Button>
                      ) : null}
                      {canSubmit ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === order.id}
                          onClick={() => void runOrderAction(order, 'submit')}
                        >
                          {t('purchase.po.submitApproval')}
                        </Button>
                      ) : null}
                      {canReceive ? (
                        <Button
                          disabled={busyId === order.id || !receiveWarehouseId}
                          onClick={() => startReceive(order)}
                        >
                          {t('purchase.receive.action')}
                        </Button>
                      ) : null}
                      {canUnreceive ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === order.id || !receiveWarehouseId}
                          onClick={() => startUnreceive(order)}
                        >
                          {t('purchase.unreceive.action')}
                        </Button>
                      ) : null}
                      {canCancel ? (
                        <Button
                          variant="secondary"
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
        <div className="form-actions form-actions mt-3 items-center">
          <span className="status-msg">
            {t('purchase.po.pageStatus', {
              page: orderMeta.page,
              totalPages: orderMeta.totalPages,
              total: orderMeta.total,
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={orderPage <= 1 || loading || ordersLoading}
            onClick={() => onOrderPageChange((p) => Math.max(1, p - 1))}
          >
            {t('common.prevPage')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={orderPage >= orderMeta.totalPages || loading || ordersLoading}
            onClick={() => onOrderPageChange((p) => p + 1)}
          >
            {t('common.nextPage')}
          </Button>
        </div>
      ) : null}

      {editingOrder ? (
        <form onSubmit={(e) => void onUpdateOrder(e)} className="mt-4">
          <h3 className="mono">
            {t('purchase.po.editDraftTitle', { number: editingOrder.number })}
          </h3>
          <label>
            {t('inventory.vendor')}
            <NativeSelect
              name="editVendorId"
              className="w-full"
              value={editVendorId}
              onChange={(e) => setEditVendorId(e.target.value)}
              required
            >
              {vendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Table className="table mt-3">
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
                    <NativeSelect
                      name="line-itemId-2"
                      className="w-full"
                      value={line.itemId}
                      onChange={(e) => updateEditLine(line.key, { itemId: e.target.value })}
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
                    <Input
                      name="line-quantity-2"
                      value={line.quantity}
                      onChange={(e) => updateEditLine(line.key, { quantity: e.target.value })}
                      required
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      name="line-unitPrice-2"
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
                      {t('purchase.lines.remove')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={addEditLine}>
              {t('purchase.lines.add')}
            </Button>
            <Button type="submit" disabled={busyId === editingOrder.id}>
              {busyId === editingOrder.id ? t('common.saving') : t('purchase.po.saveDraft')}
            </Button>
            <Button
              type="button"
              variant="secondary"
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

      {receivingOrder ? (
        <form onSubmit={(e) => void onConfirmReceive(e)} className="mt-4">
          <h3 className="mono">{t('purchase.receive.title', { number: receivingOrder.number })}</h3>
          <p className="status-msg mt-0">{t('purchase.receive.hint')}</p>
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead className="num">{t('purchase.receive.receivedOrdered')}</TableHead>
                <TableHead className="num">{t('purchase.receive.remaining')}</TableHead>
                <TableHead>{t('purchase.receive.thisQty')}</TableHead>
                <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {receivingOrder.lines.map((line) => {
                const item = itemMap.get(line.itemId);
                const remaining = Math.max(0, line.quantity - line.receivedQuantity);
                const serialTracked = Boolean(item?.serialTracked);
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
                      {line.receivedQuantity}/{line.quantity}
                    </TableCell>
                    <TableCell className="num">{remaining}</TableCell>
                    <TableCell>
                      <Input
                        name="receiveQtys"
                        value={receiveQtys[line.id] ?? '0'}
                        onChange={(e) =>
                          setReceiveQtys((prev) => ({
                            ...prev,
                            [line.id]: e.target.value,
                          }))
                        }
                        disabled={remaining <= 0}
                      />
                    </TableCell>
                    <TableCell>
                      {serialTracked ? (
                        <Textarea
                          name={`receiveSerials-${line.id}`}
                          className="min-h-16 font-mono text-xs"
                          value={receiveSerials[line.id] ?? ''}
                          onChange={(e) =>
                            setReceiveSerials((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          placeholder={t('inventory.serial.codesPlaceholder')}
                          disabled={remaining <= 0}
                        />
                      ) : (
                        <span className="status-msg">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="form-grid mt-3">
            <label>
              {t('purchase.receive.freightAmount')}
              <Input
                name="receiveFreightAmount"
                type="number"
                min="0"
                step="any"
                value={receiveFreightAmount}
                onChange={(e) => setReceiveFreightAmount(e.target.value)}
              />
            </label>
            <label>
              {t('purchase.receive.otherCostAmount')}
              <Input
                name="receiveOtherCostAmount"
                type="number"
                min="0"
                step="any"
                value={receiveOtherCostAmount}
                onChange={(e) => setReceiveOtherCostAmount(e.target.value)}
              />
            </label>
            <label>
              {t('purchase.receive.allocationBasis')}
              <NativeSelect
                name="receiveAllocationBasis"
                className="w-full"
                value={receiveAllocationBasis}
                onChange={(e) => setReceiveAllocationBasis(e.target.value as 'VALUE' | 'QUANTITY')}
              >
                <NativeSelectOption value="VALUE">
                  {t('purchase.receive.basis.value')}
                </NativeSelectOption>
                <NativeSelectOption value="QUANTITY">
                  {t('purchase.receive.basis.quantity')}
                </NativeSelectOption>
              </NativeSelect>
            </label>
          </div>
          <p className="status-msg">{t('purchase.receive.landedHint')}</p>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === receivingOrder.id}>
              {busyId === receivingOrder.id
                ? t('purchase.receive.busy')
                : t('purchase.receive.confirm')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === receivingOrder.id}
              onClick={() => {
                setReceivingOrderId(null);
                setReceiveQtys({});
                setReceiveSerials({});
                setReceiveFreightAmount('0');
                setReceiveOtherCostAmount('0');
                setReceiveAllocationBasis('VALUE');
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      {unreceivingOrder ? (
        <form onSubmit={(e) => void onConfirmUnreceive(e)} className="mt-4">
          <h3 className="mono">
            {t('purchase.unreceive.title', { number: unreceivingOrder.number })}
          </h3>
          <p className="status-msg mt-0">{t('purchase.unreceive.hint')}</p>
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead className="num">{t('purchase.receive.receivedOrdered')}</TableHead>
                <TableHead>{t('purchase.unreceive.thisQty')}</TableHead>
                <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {unreceivingOrder.lines.map((line) => {
                const item = itemMap.get(line.itemId);
                const serialTracked = Boolean(item?.serialTracked);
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
                      {line.receivedQuantity}/{line.quantity}
                    </TableCell>
                    <TableCell>
                      <Input
                        name="unreceiveQtys"
                        value={unreceiveQtys[line.id] ?? '0'}
                        onChange={(e) =>
                          setUnreceiveQtys((prev) => ({
                            ...prev,
                            [line.id]: e.target.value,
                          }))
                        }
                        disabled={line.receivedQuantity <= 0}
                      />
                    </TableCell>
                    <TableCell>
                      {serialTracked ? (
                        <Textarea
                          name={`unreceiveSerials-${line.id}`}
                          className="min-h-16 font-mono text-xs"
                          value={unreceiveSerials[line.id] ?? ''}
                          onChange={(e) =>
                            setUnreceiveSerials((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          placeholder={t('inventory.serial.codesPlaceholder')}
                          disabled={line.receivedQuantity <= 0}
                        />
                      ) : (
                        <span className="status-msg">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === unreceivingOrder.id}>
              {busyId === unreceivingOrder.id
                ? t('purchase.unreceive.busy')
                : t('purchase.unreceive.confirm')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === unreceivingOrder.id}
              onClick={() => {
                setUnreceivingOrderId(null);
                setUnreceiveQtys({});
                setUnreceiveSerials({});
              }}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
