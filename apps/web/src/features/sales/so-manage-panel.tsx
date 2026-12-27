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
  Textarea,
} from '@silky/ui';

import { useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { TableSkeleton } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  ItemDto,
  PageMeta,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { inventoryApi, salesApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';
import { SO_STATUSES, newDraftLine, type DraftLine } from './sales-helpers';

type SoManagePanelProps = {
  orders: SalesOrderDto[];
  orderMeta: PageMeta | null;
  orderPage: number;
  orderStatus: string;
  orderNumber: string;
  filterCustomerId: string;
  filterFrom: string;
  filterTo: string;
  customers: CustomerDto[];
  items: ItemDto[];
  fulfillmentWarehouses: WarehouseDto[];
  vendors: VendorDto[];
  loading: boolean;
  ordersLoading: boolean;
  hasLoaded: boolean;
  onOrderPageChange: (updater: number | ((page: number) => number)) => void;
  onOrderStatusChange: (value: string) => void;
  onOrderNumberChange: (value: string) => void;
  onFilterCustomerIdChange: (value: string) => void;
  onFilterFromChange: (value: string) => void;
  onFilterToChange: (value: string) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function SoManagePanel({
  orders,
  orderMeta,
  orderPage,
  orderStatus,
  orderNumber,
  filterCustomerId,
  filterFrom,
  filterTo,
  customers,
  items,
  fulfillmentWarehouses,
  vendors,
  loading,
  ordersLoading,
  hasLoaded,
  onOrderPageChange,
  onOrderStatusChange,
  onOrderNumberChange,
  onFilterCustomerIdChange,
  onFilterFromChange,
  onFilterToChange,
  onRefresh,
  onMessage,
  onError,
}: SoManagePanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shipWarehouseId, setShipWarehouseId] = useState('');
  const [shipBins, setShipBins] = useState<WarehouseBinDto[]>([]);
  const [shipBinId, setShipBinId] = useState('');
  const [shipLotCode, setShipLotCode] = useState('');

  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null);
  const [shipQtys, setShipQtys] = useState<Record<string, string>>({});
  const [shipSerials, setShipSerials] = useState<Record<string, string>>({});
  const [unshippingOrderId, setUnshippingOrderId] = useState<string | null>(null);
  const [unshipQtys, setUnshipQtys] = useState<Record<string, string>>({});
  const [unshipSerials, setUnshipSerials] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const [shortageOrderId, setShortageOrderId] = useState<string | null>(null);
  const [shortage, setShortage] = useState<SalesOrderPurchaseShortageDto | null>(null);
  const [shortageVendorId, setShortageVendorId] = useState('');

  const customerMap = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const warehouseMap = useMemo(
    () => new Map(fulfillmentWarehouses.map((warehouse) => [warehouse.id, warehouse])),
    [fulfillmentWarehouses],
  );
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  useEffect(() => {
    setShipWarehouseId((value) => value || fulfillmentWarehouses[0]?.id || '');
  }, [fulfillmentWarehouses]);

  useEffect(() => {
    setShortageVendorId((value) => value || vendors[0]?.id || '');
  }, [vendors]);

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
    setShipSerials({});
    setUnshippingOrderId(null);
    setEditingOrderId(null);
    onError(null);
    onMessage(null);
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
    setUnshipSerials({});
    setShippingOrderId(null);
    setEditingOrderId(null);
    onError(null);
    onMessage(null);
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
    onError(null);
    onMessage(null);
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


  async function runOrderAction(order: SalesOrderDto, action: 'submit' | 'cancel' | 'delete') {
    onError(null);
    onMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(t('inventory.confirmDeleteDraft', { number: order.number }));
      if (!ok) return;
    }
    if (action === 'submit') {
      if (!shipWarehouseId) {
        onError(t('sales.so.submitNeedsWarehouse'));
        return;
      }
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await salesApi.submitOrder(order.id, { warehouseId: shipWarehouseId });
        onMessage(t('sales.so.submitted', { number: order.number }));
      } else if (action === 'cancel') {
        await salesApi.cancelOrder(order.id);
        onMessage(t('inventory.docCancelled', { number: order.number }));
      } else {
        await salesApi.deleteOrder(order.id);
        onMessage(t('inventory.docDeleted', { number: order.number }));
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
      if (shortageOrderId === order.id) {
        setShortageOrderId(null);
        setShortage(null);
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function openShortagePurchase(order: SalesOrderDto) {
    onError(null);
    onMessage(null);
    if (!shipWarehouseId) {
      onError(t('sales.shortage.warehouseRequired'));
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
        onMessage(t('sales.shortage.noShortageCovered', { number: order.number }));
      }
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateShortagePurchase(event: SubmitEvent) {
    event.preventDefault();
    if (!shortageOrderId || !shortage) return;
    if (!shortageVendorId) {
      onError(t('sales.shortage.vendorRequired'));
      return;
    }
    const shortLines = shortage.lines.filter((line) => line.shortageQuantity > 0);
    if (!shortLines.length) {
      onError(t('sales.shortage.noneAvailable'));
      return;
    }
    setBusyId(shortageOrderId);
    onError(null);
    onMessage(null);
    try {
      const created = await salesApi.createPurchaseFromOrder(shortageOrderId, {
        vendorId: shortageVendorId,
        warehouseId: shortage.warehouseId,
      });
      onMessage(
        t('sales.shortage.created', {
          poNumber: created.number,
          soNumber:
            orders.find((o) => o.id === shortageOrderId)?.number ?? shortageOrderId.slice(0, 8),
        }),
      );
      setShortageOrderId(null);
      setShortage(null);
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
      onError(t('sales.so.linesInvalid'));
      return;
    }
    setBusyId(editingOrderId);
    onError(null);
    onMessage(null);
    try {
      const updated = await salesApi.updateOrder(editingOrderId, {
        customerId: editCustomerId,
        lines,
      });
      setEditingOrderId(null);
      setEditLines([]);
      onMessage(t('sales.so.draftUpdated', { number: updated.number }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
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
    const lines: Array<{
      lineId: string;
      quantity: number;
      binId?: string;
      lotCode?: string;
      serialNumbers?: string[];
    }> = [];
    for (const line of order.lines) {
      const quantity = Number(shipQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      const slice = useSlice
        ? { binId: shipBinId, lotCode: shipLotCode.trim() }
        : {};
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(shipSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, ...slice, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity, ...slice });
      }
    }

    if (lines.length === 0) {
      onError(t('sales.ship.qtyRequired'));
      return;
    }
    if (!shipWarehouseId) {
      onError(t('sales.ship.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    onError(null);
    onMessage(null);
    try {
      const updated = await salesApi.shipOrder(order.id, {
        warehouseId: shipWarehouseId,
        lines,
      });
      setShippingOrderId(null);
      setShipQtys({});
      setShipSerials({});
      setShipLotCode('');
      onMessage(
        updated.status === 'PARTIALLY_SHIPPED'
          ? t('sales.ship.partial', { number: order.number })
          : t('sales.ship.done', { number: order.number }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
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
    const lines: Array<{
      lineId: string;
      quantity: number;
      binId?: string;
      lotCode?: string;
      serialNumbers?: string[];
    }> = [];
    for (const line of order.lines) {
      const quantity = Number(unshipQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      const slice = useSlice
        ? { binId: shipBinId, lotCode: shipLotCode.trim() }
        : {};
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(unshipSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, ...slice, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity, ...slice });
      }
    }

    if (lines.length === 0) {
      onError(t('sales.unship.qtyRequired'));
      return;
    }
    if (!shipWarehouseId) {
      onError(t('sales.unship.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    onError(null);
    onMessage(null);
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
      setUnshipSerials({});
      setShipLotCode('');
      onMessage(
        updated.status === 'CONFIRMED'
          ? t('sales.unship.full', { number: order.number })
          : t('sales.unship.partial', { number: order.number }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }


  const shippingOrder = orders.find((order) => order.id === shippingOrderId) ?? null;
  const unshippingOrder = orders.find((order) => order.id === unshippingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;
  const shortageOrder = orders.find((order) => order.id === shortageOrderId) ?? null;

  return (
      <div className="panel">
        <div className="panel-toolbar items-end">
          <h2>{t('sales.so.title')}</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40">
              {t('inventory.docNumber')}
              <Input name="orderNumber"
                value={orderNumber}
                onChange={(e) => {
                  onOrderPageChange(1);
                  onOrderNumberChange(e.target.value);
                }}
                placeholder={t('common.fuzzyMatch')}
              />
            </label>
            <label className="min-w-40">
              {t('sales.so.customer')}
              <NativeSelect name="filterCustomerId" className="w-full"
                value={filterCustomerId}
                onChange={(e) => {
                  onOrderPageChange(1);
                  onFilterCustomerIdChange(e.target.value);
                }}
              >
                <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
                {customers.map((customer) => (
                  <NativeSelectOption key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-40">
              {t('common.status')}
              <NativeSelect name="orderStatus" className="w-full"
                value={orderStatus}
                onChange={(e) => {
                  onOrderPageChange(1);
                  onOrderStatusChange(e.target.value);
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
              <Input name="filterTo"
                type="date"
                value={filterTo}
                onChange={(e) => {
                  onOrderPageChange(1);
                  onFilterToChange(e.target.value);
                }}
              />
            </label>
            <label className="min-w-55">
              {t('sales.so.fulfillmentWarehouse')}
              <NativeSelect name="shipWarehouseId" className="w-full"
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
              <NativeSelect name="shipBinId" className="w-full"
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
                            variant="secondary"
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
              <NativeSelect name="shortageVendorId" className="w-full"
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
                variant="secondary"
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
              <NativeSelect name="editCustomerId" className="w-full"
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
                      <NativeSelect name="line-itemId-2" className="w-full"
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
                        value={line.quantity}
                        onChange={(e) => updateEditLine(line.key, { quantity: e.target.value })}
                        required
                      />
                    </TableCell>
                    <TableCell>
                      <Input name="line-unitPrice-2"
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
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.shippedQuantity);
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
                        {line.shippedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">{remaining}</TableCell>
                      <TableCell>
                        <Input name="shipQtys"
                          value={shipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setShipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={remaining <= 0}
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`shipSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={shipSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setShipSerials((prev) => ({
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
            <div className="form-actions">
              <Button type="submit" disabled={busyId === shippingOrder.id}>
                {busyId === shippingOrder.id ? t('sales.ship.busy') : t('sales.ship.confirm')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busyId === shippingOrder.id}
                onClick={() => {
                  setShippingOrderId(null);
                  setShipQtys({});
                  setShipSerials({});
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
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unshippingOrder.lines.map((line) => {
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
                        {line.shippedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell>
                        <Input name="unshipQtys"
                          value={unshipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnshipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={line.shippedQuantity <= 0}
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`unshipSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={unshipSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setUnshipSerials((prev) => ({
                                ...prev,
                                [line.id]: e.target.value,
                              }))
                            }
                            placeholder={t('inventory.serial.codesPlaceholder')}
                            disabled={line.shippedQuantity <= 0}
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
              <Button type="submit" disabled={busyId === unshippingOrder.id}>
                {busyId === unshippingOrder.id ? t('sales.unship.busy') : t('sales.unship.confirm')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busyId === unshippingOrder.id}
                onClick={() => {
                  setUnshippingOrderId(null);
                  setUnshipQtys({});
                  setUnshipSerials({});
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
