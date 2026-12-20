'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { SubcontractOrderStatus } from '@silky/common';
import {
  Button,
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
  Textarea,
} from '@silky/ui';
import type {
  BomDto,
  ItemDto,
  PageMeta,
  SubcontractOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import {
  bomApi,
  inventoryApi,
  purchaseApi,
  subcontractOrderApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function ManufacturingSubcontractSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [orders, setOrders] = useState<SubcontractOrderDto[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bomId, setBomId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [plannedQty, setPlannedQty] = useState('1');
  const [processingPrice, setProcessingPrice] = useState('0');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [receiveQtyById, setReceiveQtyById] = useState<Record<string, string>>(
    {},
  );
  const [receiveSerialsById, setReceiveSerialsById] = useState<
    Record<string, string>
  >({});
  /** Per subcontract line id → serial codes text for issue. */
  const [issueSerialsByLineId, setIssueSerialsByLineId] = useState<
    Record<string, string>
  >({});
  /** Per subcontract line id → serial codes text for unissue. */
  const [unissueSerialsByLineId, setUnissueSerialsByLineId] = useState<
    Record<string, string>
  >({});
  const [backflushById, setBackflushById] = useState<Record<string, boolean>>(
    {},
  );

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const vendorMap = useMemo(
    () => new Map(vendors.map((v) => [v.id, v])),
    [vendors],
  );
  const activeBoms = useMemo(
    () => boms.filter((bom) => bom.isActive),
    [boms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((wh) => !wh.isTransit),
    [warehouses],
  );

  const loadOrdersPage = useCallback(
    async (nextPage: number) => {
      setPageBusy(true);
      try {
        const result = await subcontractOrderApi.list({
          page: nextPage,
          pageSize: 20,
        });
        setOrders(result.items);
        setMeta(result.meta);
        setPage(result.meta.page);
      } finally {
        setPageBusy(false);
      }
    },
    [],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemPage, whPage, vendorPage, bomPage, orderPage] =
        await Promise.all([
          inventoryApi.listItems({ page: 1, pageSize: 100 }),
          inventoryApi.listWarehouses({ page: 1, pageSize: 100 }),
          purchaseApi.listVendors({ page: 1, pageSize: 100 }),
          bomApi.list({ page: 1, pageSize: 100 }),
          subcontractOrderApi.list({ page, pageSize: 20 }),
        ]);
      setItems(itemPage.items);
      setWarehouses(whPage.items);
      setVendors(vendorPage.items);
      setBoms(bomPage.items);
      setOrders(orderPage.items);
      setMeta(orderPage.meta);
      setPage(orderPage.meta.page);
      if (!warehouseId && whPage.items.find((w) => !w.isTransit)) {
        setWarehouseId(whPage.items.find((w) => !w.isTransit)!.id);
      }
      if (!vendorId && vendorPage.items[0]) {
        setVendorId(vendorPage.items[0].id);
      }
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [page, t, vendorId, warehouseId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreate(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create');
    setError(null);
    setMessage(null);
    try {
      const created = await subcontractOrderApi.create({
        bomId,
        vendorId,
        warehouseId,
        plannedQuantity: Number(plannedQty),
        processingUnitPrice: Number(processingPrice),
        notes: notes.trim() || undefined,
        dueDate: dueDate.trim() || undefined,
      });
      setMessage(
        t('manufacturing.subcontract.created', { number: created.number }),
      );
      setBomId('');
      setPlannedQty('1');
      setProcessingPrice('0');
      setNotes('');
      setDueDate('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runAction(
    id: string,
    action: () => Promise<SubcontractOrderDto>,
    successKey:
      | 'submitted'
      | 'issued'
      | 'unissued'
      | 'received'
      | 'cancelled'
      | 'deleted',
  ) {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const updated = await action();
      setMessage(
        t(`manufacturing.subcontract.${successKey}`, {
          number: updated.number,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onIssueRemaining(row: SubcontractOrderDto) {
    const lines: Array<{
      subcontractOrderLineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of row.lines) {
      const remaining = round4(line.requiredQuantity - line.issuedQuantity);
      if (!(remaining > 1e-9)) continue;
      const item = itemMap.get(line.componentItemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(
          issueSerialsByLineId[line.id],
        );
        if (serialNumbers.length !== remaining) {
          setError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: remaining,
          serialNumbers,
        });
      } else {
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: remaining,
        });
      }
    }
    if (lines.length === 0) {
      setError(t('manufacturing.subcontract.noIssuable'));
      return;
    }
    await runAction(
      row.id,
      () => subcontractOrderApi.issue(row.id, { lines }),
      'issued',
    );
    setIssueSerialsByLineId((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        delete next[line.subcontractOrderLineId];
      }
      return next;
    });
  }

  async function onUnissueIssued(row: SubcontractOrderDto) {
    if (Number(row.completedQuantity) > 1e-9) {
      setError(t('manufacturing.subcontract.cannotUnissueAfterReceive'));
      return;
    }
    const lines: Array<{
      subcontractOrderLineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of row.lines) {
      const issued = round4(line.issuedQuantity);
      if (!(issued > 1e-9)) continue;
      const item = itemMap.get(line.componentItemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(
          unissueSerialsByLineId[line.id],
        );
        if (serialNumbers.length !== issued) {
          setError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: issued,
          serialNumbers,
        });
      } else {
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: issued,
        });
      }
    }
    if (lines.length === 0) {
      setError(t('manufacturing.subcontract.noUnissuable'));
      return;
    }
    await runAction(
      row.id,
      () => subcontractOrderApi.unissue(row.id, { lines }),
      'unissued',
    );
    setUnissueSerialsByLineId((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        delete next[line.subcontractOrderLineId];
      }
      return next;
    });
  }

  async function onReceive(row: SubcontractOrderDto) {
    const raw = receiveQtyById[row.id] ?? '';
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError(t('manufacturing.subcontract.receiveQtyRequired'));
      return;
    }
    const backflush = backflushById[row.id] === true;
    const fgItem = itemMap.get(row.itemId);
    let serialNumbers: string[] | undefined;
    if (fgItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(receiveSerialsById[row.id]);
      if (serialNumbers.length !== qty) {
        setError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    await runAction(
      row.id,
      () =>
        subcontractOrderApi.receive(row.id, {
          quantity: qty,
          backflush,
          ...(serialNumbers ? { serialNumbers } : {}),
        }),
      'received',
    );
    setReceiveQtyById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setReceiveSerialsById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setBackflushById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
  }

  if (!hasLoaded && loading) {
    return (
      <>
        <StatusBanner
          error={error}
          message={message}
          loading={t('manufacturing.loading')}
        />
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
        <div className="panel-toolbar">
          <h2>{t('manufacturing.subcontract.title')}</h2>
        </div>
        <p className="lede mb-4">{t('manufacturing.subcontract.lede')}</p>

        <form className="form-grid mb-4" onSubmit={onCreate}>
          <Field>
            <FieldLabel>{t('manufacturing.bom.title')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={bomId}
              onChange={(e) => setBomId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('manufacturing.mrp.selectActiveBom')}
              </NativeSelectOption>
              {activeBoms.map((bom) => (
                <NativeSelectOption key={bom.id} value={bom.id}>
                  {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('purchase.vendors.title')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('manufacturing.mrp.selectVendor')}
              </NativeSelectOption>
              {vendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('inventory.warehouse')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('inventory.validation.selectWarehouse')}
              </NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('manufacturing.subcontract.plannedQty')}</FieldLabel>
            <Input
              type="number"
              min="0.0001"
              step="any"
              value={plannedQty}
              onChange={(e) => setPlannedQty(e.target.value)}
              required
            />
          </Field>
          <Field>
            <FieldLabel>
              {t('manufacturing.subcontract.processingPrice')}
            </FieldLabel>
            <Input
              type="number"
              min="0"
              step="any"
              value={processingPrice}
              onChange={(e) => setProcessingPrice(e.target.value)}
              required
            />
          </Field>
          <Field>
            <FieldLabel>{t('manufacturing.workOrder.dueDate')}</FieldLabel>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>{t('common.notes')}</FieldLabel>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={200}
            />
          </Field>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create'}>
              {t('manufacturing.subcontract.create')}
            </Button>
          </div>
        </form>

        {pageBusy && orders.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : orders.length === 0 ? (
          <p className="status-msg">{t('manufacturing.subcontract.empty')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('manufacturing.subcontract.colNumber')}</TableHead>
                <TableHead>{t('purchase.vendors.title')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.subcontract.plannedQty')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.subcontract.completedQty')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.subcontract.processingPrice')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.subcontract.wip')}
                </TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('manufacturing.subcontract.linkedPo')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((row) => {
                const canIssue =
                  row.status === SubcontractOrderStatus.RELEASED ||
                  row.status === SubcontractOrderStatus.IN_PROGRESS;
                const canReceive = canIssue;
                const canSubmit = row.status === SubcontractOrderStatus.DRAFT;
                const canCancel =
                  row.status === SubcontractOrderStatus.DRAFT ||
                  row.status === SubcontractOrderStatus.PENDING_APPROVAL ||
                  row.status === SubcontractOrderStatus.RELEASED ||
                  (row.status === SubcontractOrderStatus.IN_PROGRESS &&
                    Number(row.completedQuantity) <= 1e-9);
                const canDelete = row.status === SubcontractOrderStatus.DRAFT;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell>
                      {vendorMap.get(row.vendorId)?.code ??
                        row.vendorId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">
                      {itemMap.get(row.itemId)?.sku ?? row.itemId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="num">{row.plannedQuantity}</TableCell>
                    <TableCell className="num">
                      {row.completedQuantity}
                    </TableCell>
                    <TableCell className="num">
                      {row.processingUnitPrice}
                    </TableCell>
                    <TableCell className="num">{row.wipAmount}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="mono">
                      {row.purchaseOrderId
                        ? row.purchaseOrderId.slice(0, 8)
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions flex-wrap">
                        {canSubmit ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyId === row.id}
                            onClick={() =>
                              void runAction(
                                row.id,
                                () => subcontractOrderApi.submit(row.id),
                                'submitted',
                              )
                            }
                          >
                            {t('common.submit')}
                          </Button>
                        ) : null}
                        {canIssue ? (
                          <div className="flex w-full flex-col gap-2">
                            {row.lines
                              .filter((line) => {
                                const rem = round4(
                                  line.requiredQuantity - line.issuedQuantity,
                                );
                                return (
                                  rem > 1e-9 &&
                                  itemMap.get(line.componentItemId)
                                    ?.serialTracked === true
                                );
                              })
                              .map((line) => (
                                <Textarea
                                  key={`sco-issue-sn-${line.id}`}
                                  name={`sco-issue-serials-${line.id}`}
                                  className="min-h-14 w-48 font-mono text-xs"
                                  value={issueSerialsByLineId[line.id] ?? ''}
                                  onChange={(e) =>
                                    setIssueSerialsByLineId((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={`${t('inventory.serial.codesPlaceholder')} (${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId})`}
                                />
                              ))}
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="w-fit"
                              disabled={busyId === row.id}
                              onClick={() => void onIssueRemaining(row)}
                            >
                              {t('manufacturing.subcontract.issueRemaining')}
                            </Button>
                            {Number(row.completedQuantity) <= 1e-9 &&
                            row.lines.some(
                              (line) => Number(line.issuedQuantity) > 1e-9,
                            ) ? (
                              <>
                                {row.lines
                                  .filter(
                                    (line) =>
                                      Number(line.issuedQuantity) > 1e-9 &&
                                      itemMap.get(line.componentItemId)
                                        ?.serialTracked === true,
                                  )
                                  .map((line) => (
                                    <Textarea
                                      key={`sco-unissue-sn-${line.id}`}
                                      name={`sco-unissue-serials-${line.id}`}
                                      className="min-h-14 w-48 font-mono text-xs"
                                      value={
                                        unissueSerialsByLineId[line.id] ?? ''
                                      }
                                      onChange={(e) =>
                                        setUnissueSerialsByLineId((prev) => ({
                                          ...prev,
                                          [line.id]: e.target.value,
                                        }))
                                      }
                                      placeholder={`${t('inventory.serial.codesPlaceholder')} (${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId})`}
                                    />
                                  ))}
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  className="w-fit"
                                  disabled={busyId === row.id}
                                  onClick={() => void onUnissueIssued(row)}
                                >
                                  {t('manufacturing.subcontract.unissueIssued')}
                                </Button>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                        {canReceive ? (
                          <>
                            <Input
                              className="w-24"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={t(
                                'manufacturing.subcontract.receiveQty',
                              )}
                              value={receiveQtyById[row.id] ?? ''}
                              onChange={(e) =>
                                setReceiveQtyById((prev) => ({
                                  ...prev,
                                  [row.id]: e.target.value,
                                }))
                              }
                            />
                            {itemMap.get(row.itemId)?.serialTracked ? (
                              <Textarea
                                name={`sco-receive-serials-${row.id}`}
                                className="min-h-14 w-48 font-mono text-xs"
                                value={receiveSerialsById[row.id] ?? ''}
                                onChange={(e) =>
                                  setReceiveSerialsById((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                                placeholder={t(
                                  'inventory.serial.codesPlaceholder',
                                )}
                              />
                            ) : null}
                            <Field
                              orientation="horizontal"
                              className="w-auto items-center gap-2"
                            >
                              <Checkbox
                                id={`sco-backflush-${row.id}`}
                                checked={backflushById[row.id] === true}
                                onCheckedChange={(checked) =>
                                  setBackflushById((prev) => ({
                                    ...prev,
                                    [row.id]: checked === true,
                                  }))
                                }
                              />
                              <FieldLabel htmlFor={`sco-backflush-${row.id}`}>
                                {t('manufacturing.subcontract.backflush')}
                              </FieldLabel>
                            </Field>
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyId === row.id}
                              onClick={() => void onReceive(row)}
                            >
                              {t('manufacturing.subcontract.receive')}
                            </Button>
                          </>
                        ) : null}
                        {canCancel ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={busyId === row.id}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  t('manufacturing.subcontract.confirmCancel'),
                                )
                              ) {
                                return;
                              }
                              void runAction(
                                row.id,
                                () => subcontractOrderApi.cancel(row.id),
                                'cancelled',
                              );
                            }}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canDelete ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busyId === row.id}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  t('manufacturing.subcontract.confirmDelete'),
                                )
                              ) {
                                return;
                              }
                              void runAction(
                                row.id,
                                async () => {
                                  await subcontractOrderApi.delete(row.id);
                                  return row;
                                },
                                'deleted',
                              );
                            }}
                          >
                            {t('common.delete')}
                          </Button>
                        ) : null}
                      </div>
                      {row.lines.length > 0 ? (
                        <div className="status-msg mt-2">
                          {row.lines
                            .map((line) => {
                              const sku =
                                itemMap.get(line.componentItemId)?.sku ??
                                line.componentItemId.slice(0, 8);
                              return `${sku} ${line.issuedQuantity}/${line.requiredQuantity}`;
                            })
                            .join(' · ')}
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={page}
          totalPages={meta?.totalPages ?? 1}
          total={meta?.total ?? orders.length}
          busy={pageBusy}
          onChange={(next) => {
            void loadOrdersPage(next);
          }}
        />
      </div>
    </>
  );
}
