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

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  ItemDto,
  PageMeta,
  SalesOrderDto,
  SalesReturnDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { inventoryApi, salesApi, salesReturnApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';

export function SalesReturnsSection() {
  const t = useT();
  const [liveCustomers, setLiveCustomers] = useState<CustomerDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [shipWarehouseId, setShipWarehouseId] = useState('');
  const [shipBins, setShipBins] = useState<WarehouseBinDto[]>([]);
  const [returnBinId, setReturnBinId] = useState('');
  const [returnLotCode, setReturnLotCode] = useState('');

  const [returns, setReturns] = useState<SalesReturnDto[]>([]);
  const [returnsPage, setReturnsPage] = useState(1);
  const [returnsMeta, setReturnsMeta] = useState<PageMeta | null>(null);
  const [srCustomerId, setSrCustomerId] = useState('');
  const [srSourceSoId, setSrSourceSoId] = useState('');
  const [srQty, setSrQty] = useState('1');
  const [srReason, setSrReason] = useState('');
  const [srItemId, setSrItemId] = useState('');
  const [receivingReturnId, setReceivingReturnId] = useState<string | null>(null);
  const [srReceiveQtys, setSrReceiveQtys] = useState<Record<string, string>>({});
  const [srReceiveSerials, setSrReceiveSerials] = useState<Record<string, string>>({});
  const [unreceivingReturnId, setUnreceivingReturnId] = useState<string | null>(null);
  const [srUnreceiveQtys, setSrUnreceiveQtys] = useState<Record<string, string>>({});
  const [srUnreceiveSerials, setSrUnreceiveSerials] = useState<Record<string, string>>({});

  const customerMap = useMemo(
    () => new Map(liveCustomers.map((customer) => [customer.id, customer])),
    [liveCustomers],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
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
  const orderNumberById = useMemo(
    () => new Map(orders.map((order) => [order.id, order.number])),
    [orders],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveCustomerPage, nextItems, nextWarehouses, pagedOrders, pagedReturns] =
        await Promise.all([
          salesApi.listCustomers({ page: 1, pageSize: 100 }),
          inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          inventoryApi.listWarehouses({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          salesApi.listOrders({ page: 1, pageSize: 100 }),
          salesReturnApi.list({ page: 1, pageSize: 20 }),
        ]);
      setLiveCustomers(liveCustomerPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setReturns(pagedReturns.items);
      setReturnsPage(1);
      setReturnsMeta(pagedReturns.meta);
      setSrCustomerId((value) => value || liveCustomerPage.items[0]?.id || '');
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setSrItemId((value) => value || firstActive?.id || '');
      setShipWarehouseId(
        (value) => value || nextWarehouses.find((warehouse) => !warehouse.isTransit)?.id || '',
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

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

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  useEffect(() => {
    if (!shipWarehouseId) {
      setShipBins([]);
      setReturnBinId('');
      return;
    }
    let cancelled = false;
    void inventoryApi
      .listWarehouseBins(shipWarehouseId)
      .then((bins) => {
        if (cancelled) return;
        setShipBins(bins);
        setReturnBinId((prev) => (prev && bins.some((bin) => bin.id === prev) ? prev : ''));
      })
      .catch(() => {
        if (!cancelled) setShipBins([]);
      });
    return () => {
      cancelled = true;
    };
  }, [shipWarehouseId]);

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
      const sourceSo = srSourceSoId ? orders.find((order) => order.id === srSourceSoId) : undefined;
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

  async function runSalesReturnAction(doc: SalesReturnDto, action: 'submit' | 'cancel' | 'delete') {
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
    setUnreceivingReturnId(null);
    setSrUnreceiveQtys({});
    setSrUnreceiveSerials({});
    setReceivingReturnId(doc.id);
    setSrReceiveQtys(qtys);
    setSrReceiveSerials({});
    if (doc.warehouseId) setShipWarehouseId(doc.warehouseId);
  }

  function startUnreceiveReturn(doc: SalesReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.receivedQuantity));
    }
    setReceivingReturnId(null);
    setSrReceiveQtys({});
    setSrReceiveSerials({});
    setUnreceivingReturnId(doc.id);
    setSrUnreceiveQtys(qtys);
    setSrUnreceiveSerials({});
    if (doc.warehouseId) setShipWarehouseId(doc.warehouseId);
  }

  async function onConfirmReceiveReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!receivingReturnId) return;
    const doc = returns.find((row) => row.id === receivingReturnId);
    if (!doc) return;
    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of doc.lines) {
      const quantity = Number(srReceiveQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(srReceiveSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          setError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity });
      }
    }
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
      setSrReceiveSerials({});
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

  async function onConfirmUnreceiveReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!unreceivingReturnId) return;
    const doc = returns.find((row) => row.id === unreceivingReturnId);
    if (!doc) return;
    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of doc.lines) {
      const quantity = Number(srUnreceiveQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(srUnreceiveSerials[line.id]);
        if (serialNumbers.length !== quantity) {
          setError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({ lineId: line.id, quantity, serialNumbers });
      } else {
        lines.push({ lineId: line.id, quantity });
      }
    }
    if (lines.length === 0) {
      setError(t('sales.return.unreceiveQtyRequired'));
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
      const updated = await salesReturnApi.unreceive(doc.id, {
        warehouseId: doc.warehouseId ?? shipWarehouseId,
        lines,
      });
      setUnreceivingReturnId(null);
      setSrUnreceiveQtys({});
      setSrUnreceiveSerials({});
      setMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? t('sales.return.partialUnreceived', { number: doc.number })
          : t('sales.return.unreceived', { number: doc.number }),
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
        <h2>{t('sales.return.title')}</h2>
        <p className="status-msg mt-0">{t('sales.return.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesReturn}>
          <label>
            {t('sales.so.customer')}
            <NativeSelect
              name="srCustomerId"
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
            <NativeSelect
              name="srSourceSoId"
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
            <NativeSelect
              name="srItemId"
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
            <Input name="srQty" value={srQty} onChange={(e) => setSrQty(e.target.value)} required />
          </label>
          <label>
            {t('common.reason')}
            <Input
              name="srReason"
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
                const canUnreceive =
                  doc.status === 'PARTIALLY_RECEIVED' || doc.status === 'RECEIVED';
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
                    <TableCell>
                      {wh ? wh.code : doc.warehouseId ? doc.warehouseId.slice(0, 8) : '—'}
                    </TableCell>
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
                        {canUnreceive ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => startUnreceiveReturn(doc)}
                          >
                            {t('sales.return.unreceive')}
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesReturnAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="secondary"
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
                <NativeSelect
                  name="returnBinId"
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
                <Input
                  name="returnLotCode"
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
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(returns.find((row) => row.id === receivingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  const serialTracked = Boolean(item?.serialTracked);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}
                      </TableCell>
                      <TableCell className="num">
                        {line.receivedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">
                        <Input
                          name="srReceiveQtys"
                          value={srReceiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setSrReceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`srReceiveSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={srReceiveSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setSrReceiveSerials((prev) => ({
                                ...prev,
                                [line.id]: e.target.value,
                              }))
                            }
                            placeholder={t('inventory.serial.codesPlaceholder')}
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
              <Button type="submit" disabled={busyId === receivingReturnId}>
                {t('sales.return.confirmReceive')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setReceivingReturnId(null);
                  setSrReceiveQtys({});
                  setSrReceiveSerials({});
                  setReturnLotCode('');
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {unreceivingReturnId ? (
          <form className="mt-4" onSubmit={onConfirmUnreceiveReturn}>
            <h3 className="mb-2 text-sm font-medium">
              {t('sales.return.unreceiveTitle', {
                number: returns.find((row) => row.id === unreceivingReturnId)?.number ?? '',
              })}
            </h3>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('sales.return.receivedExpected')}</TableHead>
                  <TableHead className="num">{t('sales.return.thisQty')}</TableHead>
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(returns.find((row) => row.id === unreceivingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  const serialTracked = Boolean(item?.serialTracked);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}
                      </TableCell>
                      <TableCell className="num">
                        {line.receivedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">
                        <Input
                          name="srUnreceiveQtys"
                          value={srUnreceiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setSrUnreceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`srUnreceiveSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={srUnreceiveSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setSrUnreceiveSerials((prev) => ({
                                ...prev,
                                [line.id]: e.target.value,
                              }))
                            }
                            placeholder={t('inventory.serial.codesPlaceholder')}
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
              <Button type="submit" disabled={busyId === unreceivingReturnId}>
                {t('sales.return.confirmUnreceive')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setUnreceivingReturnId(null);
                  setSrUnreceiveQtys({});
                  setSrUnreceiveSerials({});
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
    </>
  );
}
