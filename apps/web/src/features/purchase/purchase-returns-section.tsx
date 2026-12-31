'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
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
  PurchaseReturnDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, purchaseApi, purchaseReturnApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';

export function PurchaseReturnsSection() {
  const t = useT();
  const [liveVendors, setLiveVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [returns, setReturns] = useState<PurchaseReturnDto[]>([]);
  const [returnMeta, setReturnMeta] = useState<PageMeta | null>(null);
  const [returnsPage, setReturnsPage] = useState(1);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [prVendorId, setPrVendorId] = useState('');
  const [prSourcePoId, setPrSourcePoId] = useState('');
  const [prQty, setPrQty] = useState('1');
  const [prReason, setPrReason] = useState('');
  const [prItemId, setPrItemId] = useState('');
  const [postingReturnId, setPostingReturnId] = useState<string | null>(null);
  const [postQtys, setPostQtys] = useState<Record<string, string>>({});
  const [postSerials, setPostSerials] = useState<Record<string, string>>({});
  const [unreturningReturnId, setUnreturningReturnId] = useState<string | null>(null);
  const [unreturnQtys, setUnreturnQtys] = useState<Record<string, string>>({});
  const [unreturnSerials, setUnreturnSerials] = useState<Record<string, string>>({});
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');

  const vendorMap = useMemo(
    () => new Map(liveVendors.map((vendor) => [vendor.id, vendor])),
    [liveVendors],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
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

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveVendorPage, nextItems, nextWarehouses, pagedOrders, pagedReturns] =
        await Promise.all([
          purchaseApi.listVendors({ page: 1, pageSize: 100 }),
          inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          inventoryApi.listWarehouses({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          purchaseApi.listOrders({ page: 1, pageSize: 100 }),
          purchaseReturnApi.list({ page: 1, pageSize: 20 }),
        ]);

      setLiveVendors(liveVendorPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setReturns(pagedReturns.items);
      setReturnsPage(1);
      setReturnMeta(pagedReturns.meta);

      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setPrVendorId((value) => value || liveVendorPage.items[0]?.id || '');
      setPrItemId((value) => value || firstActive?.id || '');
      setReceiveWarehouseId(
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
      const paged = await purchaseReturnApi.list({ page, pageSize: 20 });
      setReturns(paged.items);
      setReturnsPage(page);
      setReturnMeta(paged.meta);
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

  async function onCreateReturn(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(prQty);
    if (!prVendorId || !prItemId || !Number.isFinite(qty) || qty <= 0) {
      setError(t('purchase.return.validation'));
      return;
    }
    setBusyId('create-pr');
    try {
      const sourcePo = prSourcePoId ? orders.find((order) => order.id === prSourcePoId) : undefined;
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
      setMessage(t('purchase.return.created', { number: created.number }));
      setPrQty('1');
      setPrReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runReturnAction(doc: PurchaseReturnDto, action: 'submit' | 'cancel' | 'delete') {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseReturnApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        await purchaseReturnApi.submit(doc.id);
        setMessage(t('purchase.return.submitted', { number: doc.number }));
      } else {
        await purchaseReturnApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function startPostReturn(doc: PurchaseReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.quantity - line.returnedQuantity));
    }
    setUnreturningReturnId(null);
    setUnreturnQtys({});
    setUnreturnSerials({});
    setPostingReturnId(doc.id);
    setPostQtys(qtys);
    setPostSerials({});
    if (doc.warehouseId) setReceiveWarehouseId(doc.warehouseId);
  }

  function startUnreturn(doc: PurchaseReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.returnedQuantity));
    }
    setPostingReturnId(null);
    setPostQtys({});
    setPostSerials({});
    setUnreturningReturnId(doc.id);
    setUnreturnQtys(qtys);
    setUnreturnSerials({});
    if (doc.warehouseId) setReceiveWarehouseId(doc.warehouseId);
  }

  async function onConfirmPostReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!postingReturnId) return;
    const doc = returns.find((row) => row.id === postingReturnId);
    if (!doc) return;
    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of doc.lines) {
      const quantity = Number(postQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(postSerials[line.id]);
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
      setError(t('purchase.return.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      setError(t('purchase.return.warehouseRequired'));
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
      setPostSerials({});
      setMessage(
        updated.status === 'PARTIALLY_RETURNED'
          ? t('purchase.return.partialPosted', { number: doc.number })
          : t('purchase.return.posted', { number: doc.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnreturn(event: SubmitEvent) {
    event.preventDefault();
    if (!unreturningReturnId) return;
    const doc = returns.find((row) => row.id === unreturningReturnId);
    if (!doc) return;
    const lines: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of doc.lines) {
      const quantity = Number(unreturnQtys[line.id] ?? '0');
      if (!(quantity > 0)) continue;
      const item = itemMap.get(line.itemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(unreturnSerials[line.id]);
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
      setError(t('purchase.return.unreturnQtyRequired'));
      return;
    }
    if (!doc.warehouseId && !receiveWarehouseId) {
      setError(t('purchase.return.warehouseRequired'));
      return;
    }
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseReturnApi.unreturn(doc.id, {
        warehouseId: doc.warehouseId ?? receiveWarehouseId,
        lines,
      });
      setUnreturningReturnId(null);
      setUnreturnQtys({});
      setUnreturnSerials({});
      setMessage(
        updated.status === 'PARTIALLY_RETURNED'
          ? t('purchase.return.partialUnreturned', { number: doc.number })
          : t('purchase.return.unreturned', { number: doc.number }),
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
      <div className="panel">
        <h2>{t('purchase.return.title')}</h2>
        <p className="status-msg mt-0">{t('purchase.return.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateReturn}>
          <label>
            {t('inventory.vendor')}
            <NativeSelect
              name="prVendorId"
              className="w-full"
              value={prVendorId}
              onChange={(e) => setPrVendorId(e.target.value)}
              required
            >
              {liveVendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('purchase.return.sourcePo')}
            <NativeSelect
              name="prSourcePoId"
              className="w-full"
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
              <NativeSelectOption value="">{t('purchase.return.noLink')}</NativeSelectOption>
              {receivablePos.map((order) => (
                <NativeSelectOption key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="prItemId"
              className="w-full"
              value={prItemId}
              onChange={(e) => setPrItemId(e.target.value)}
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
            <Input name="prQty" value={prQty} onChange={(e) => setPrQty(e.target.value)} required />
          </label>
          <label>
            {t('inventory.reason')}
            <Input
              name="prReason"
              value={prReason}
              onChange={(e) => setPrReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-pr'}>
              {t('purchase.return.create')}
            </Button>
          </div>
        </form>

        {returns.length === 0 ? (
          <p className="status-msg">
            {returnMeta
              ? t('purchase.return.emptyWithTotal', { total: returnMeta.total })
              : t('purchase.return.empty')}
          </p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('inventory.vendor')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {returns.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.returnedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = doc.status === 'DRAFT';
                const canPost = doc.status === 'SUBMITTED' || doc.status === 'PARTIALLY_RETURNED';
                const canUnreturn =
                  doc.status === 'PARTIALLY_RETURNED' || doc.status === 'RETURNED';
                const canCancel =
                  (doc.status === 'DRAFT' ||
                    doc.status === 'PENDING_APPROVAL' ||
                    doc.status === 'SUBMITTED') &&
                  doc.lines.every((line) => line.returnedQuantity === 0);
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{summary || '—'}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'submit')}
                          >
                            {t('purchase.po.submitApproval')}
                          </Button>
                        ) : null}
                        {canPost ? (
                          <Button disabled={busyId === doc.id} onClick={() => startPostReturn(doc)}>
                            {t('purchase.return.post')}
                          </Button>
                        ) : null}
                        {canUnreturn ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => startUnreturn(doc)}
                          >
                            {t('purchase.return.unreturn')}
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runReturnAction(doc, 'delete')}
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

        {postingReturnId ? (
          <form className="mt-4" onSubmit={onConfirmPostReturn}>
            <h3 className="mb-2 text-sm font-medium">
              {t('purchase.return.postTitle', {
                number: returns.find((row) => row.id === postingReturnId)?.number ?? '',
              })}
            </h3>
            <label className="mb-3 block max-w-55">
              {t('inventory.warehouse')}
              <NativeSelect
                name="receiveWarehouseId-2"
                className="w-full"
                value={receiveWarehouseId}
                disabled={Boolean(returns.find((row) => row.id === postingReturnId)?.warehouseId)}
                onChange={(e) => setReceiveWarehouseId(e.target.value)}
              >
                {fulfillmentWarehouses.map((warehouse) => (
                  <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('purchase.return.returnedExpected')}</TableHead>
                  <TableHead className="num">{t('purchase.return.thisQty')}</TableHead>
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(returns.find((row) => row.id === postingReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  const serialTracked = Boolean(item?.serialTracked);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}
                      </TableCell>
                      <TableCell className="num">
                        {line.returnedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">
                        <Input
                          name="postQtys"
                          value={postQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setPostQtys((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`postSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={postSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setPostSerials((prev) => ({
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
              <Button type="submit" disabled={busyId === postingReturnId}>
                {t('purchase.return.confirmPost')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setPostingReturnId(null);
                  setPostQtys({});
                  setPostSerials({});
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {unreturningReturnId ? (
          <form className="mt-4" onSubmit={onConfirmUnreturn}>
            <h3 className="mb-2 text-sm font-medium">
              {t('purchase.return.unreturnTitle', {
                number: returns.find((row) => row.id === unreturningReturnId)?.number ?? '',
              })}
            </h3>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('purchase.return.returnedExpected')}</TableHead>
                  <TableHead className="num">{t('purchase.return.thisQty')}</TableHead>
                  <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(returns.find((row) => row.id === unreturningReturnId)?.lines ?? []).map((line) => {
                  const item = itemMap.get(line.itemId);
                  const serialTracked = Boolean(item?.serialTracked);
                  return (
                    <TableRow key={line.id}>
                      <TableCell>
                        {item ? `${item.sku} · ${item.name}` : line.itemId.slice(0, 8)}
                      </TableCell>
                      <TableCell className="num">
                        {line.returnedQuantity}/{line.quantity}
                      </TableCell>
                      <TableCell className="num">
                        <Input
                          name="unreturnQtys"
                          value={unreturnQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnreturnQtys((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {serialTracked ? (
                          <Textarea
                            name={`unreturnSerials-${line.id}`}
                            className="min-h-16 font-mono text-xs"
                            value={unreturnSerials[line.id] ?? ''}
                            onChange={(e) =>
                              setUnreturnSerials((prev) => ({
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
              <Button type="submit" disabled={busyId === unreturningReturnId}>
                {t('purchase.return.confirmUnreturn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setUnreturningReturnId(null);
                  setUnreturnQtys({});
                  setUnreturnSerials({});
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
        <Pager
          page={returnsPage}
          totalPages={returnMeta?.totalPages ?? 1}
          total={returnMeta?.total ?? returns.length}
          busy={pageBusy === 'returns'}
          onChange={(page) => void loadReturnsPage(page)}
        />
      </div>
    </>
  );
}
