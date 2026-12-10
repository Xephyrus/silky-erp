'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { BomExplosionMode, WorkOrderStatus } from '@silky/common';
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
} from '@silky/ui';
import type {
  BomDto,
  ItemDto,
  MrpDemandNetRequirementLineDto,
  MrpNetRequirementLineDto,
  PageMeta,
  VendorDto,
  WarehouseDto,
  WorkOrderDto,
} from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import {
  bomApi,
  inventoryApi,
  mrpApi,
  purchaseApi,
  workOrderApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type BomLineDraft = { componentItemId: string; quantity: string };

export function ManufacturingPanel() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
  const [workOrdersPage, setWorkOrdersPage] = useState(1);
  const [workOrdersMeta, setWorkOrdersMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bomCode, setBomCode] = useState('');
  const [bomName, setBomName] = useState('');
  const [bomItemId, setBomItemId] = useState('');
  const [bomOutputQty, setBomOutputQty] = useState('1');
  const [bomActive, setBomActive] = useState(true);
  const [bomExplosionMode, setBomExplosionMode] = useState<BomExplosionMode>(
    BomExplosionMode.LEAF,
  );
  const [bomLines, setBomLines] = useState<BomLineDraft[]>([
    { componentItemId: '', quantity: '1' },
  ]);
  const [editingBomId, setEditingBomId] = useState<string | null>(null);

  const [woBomId, setWoBomId] = useState('');
  const [woWarehouseId, setWoWarehouseId] = useState('');
  const [woPlannedQty, setWoPlannedQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  const [completeQtyById, setCompleteQtyById] = useState<Record<string, string>>({});

  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [mrpBomId, setMrpBomId] = useState('');
  const [mrpWarehouseId, setMrpWarehouseId] = useState('');
  const [mrpQty, setMrpQty] = useState('1');
  const [mrpVendorId, setMrpVendorId] = useState('');
  const [mrpUnitPrice, setMrpUnitPrice] = useState('1');
  const [mrpLines, setMrpLines] = useState<MrpNetRequirementLineDto[]>([]);
  const [demandWarehouseId, setDemandWarehouseId] = useState('');
  const [demandIncludeWo, setDemandIncludeWo] = useState(true);
  const [demandIncludeSo, setDemandIncludeSo] = useState(true);
  const [demandVendorId, setDemandVendorId] = useState('');
  const [demandUnitPrice, setDemandUnitPrice] = useState('1');
  const [demandLines, setDemandLines] = useState<
    MrpDemandNetRequirementLineDto[]
  >([]);
  const [demandMeta, setDemandMeta] = useState<{
    workOrderCount: number;
    salesOrderCount: number;
  } | null>(null);

  const itemMap = useMemo(() => new Map(items.map((row) => [row.id, row])), [items]);
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((row) => [row.id, row])),
    [warehouses],
  );
  const activeBoms = useMemo(() => boms.filter((row) => row.isActive), [boms]);
  const itemsWithActiveBom = useMemo(
    () => new Set(activeBoms.map((row) => row.itemId)),
    [activeBoms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((row) => !row.isTransit),
    [warehouses],
  );
  const mrpNetLines = useMemo(
    () => mrpLines.filter((line) => line.netQuantity > 1e-9),
    [mrpLines],
  );
  const demandBuyLines = useMemo(
    () =>
      demandLines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ),
    [demandLines],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, nextBoms, pagedWorkOrders, nextVendors] =
        await Promise.all([
          inventoryApi.listItems(),
          inventoryApi.listWarehouses(),
          bomApi.list(),
          workOrderApi.list({ page: 1, pageSize: 20 }),
          purchaseApi.listVendors(),
        ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setBoms(nextBoms);
      setWorkOrders(pagedWorkOrders.items);
      setWorkOrdersPage(1);
      setWorkOrdersMeta(pagedWorkOrders.meta);
      setVendors(nextVendors);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadWorkOrdersPage(page: number) {
    setPageBusy(true);
    setError(null);
    try {
      const paged = await workOrderApi.list({ page, pageSize: 20 });
      setWorkOrders(paged.items);
      setWorkOrdersPage(page);
      setWorkOrdersMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function resetBomForm() {
    setBomCode('');
    setBomName('');
    setBomItemId('');
    setBomOutputQty('1');
    setBomActive(true);
    setBomExplosionMode(BomExplosionMode.LEAF);
    setBomLines([{ componentItemId: '', quantity: '1' }]);
    setEditingBomId(null);
  }

  function startEditBom(row: BomDto) {
    setEditingBomId(row.id);
    setBomCode(row.code);
    setBomName(row.name);
    setBomItemId(row.itemId);
    setBomOutputQty(String(row.outputQuantity));
    setBomActive(row.isActive);
    setBomExplosionMode(row.explosionMode ?? BomExplosionMode.LEAF);
    setBomLines(
      row.lines.map((line) => ({
        componentItemId: line.componentItemId,
        quantity: String(line.quantity),
      })),
    );
  }

  async function onSubmitBom(event: SubmitEvent) {
    event.preventDefault();
    setBusyId(editingBomId ? `bom-edit-${editingBomId}` : 'create-bom');
    setError(null);
    setMessage(null);
    try {
      const lines = bomLines
        .filter((line) => line.componentItemId && line.quantity)
        .map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        }));
      const body = {
        code: bomCode.trim(),
        name: bomName.trim(),
        itemId: bomItemId,
        outputQuantity: Number(bomOutputQty),
        isActive: bomActive,
        explosionMode: bomExplosionMode,
        lines,
      };
      if (editingBomId) {
        await bomApi.update(editingBomId, body);
        setMessage(t('manufacturing.bom.updated'));
      } else {
        await bomApi.create(body);
        setMessage(t('manufacturing.bom.created'));
      }
      resetBomForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteBom(row: BomDto) {
    if (!window.confirm(t('manufacturing.bom.confirmDelete', { code: row.code })))
      return;
    setBusyId(`bom-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await bomApi.delete(row.id);
      setMessage(t('manufacturing.bom.deleted', { code: row.code }));
      if (editingBomId === row.id) resetBomForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSubmitWorkOrder(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-wo');
    setError(null);
    setMessage(null);
    try {
      const created = await workOrderApi.create({
        bomId: woBomId,
        warehouseId: woWarehouseId,
        plannedQuantity: Number(woPlannedQty),
        notes: woNotes.trim() || undefined,
      });
      setMessage(t('manufacturing.workOrder.created', { number: created.number }));
      setWoBomId('');
      setWoPlannedQty('1');
      setWoNotes('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunMrp(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('mrp-run');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.netRequirements({
        bomId: mrpBomId,
        quantity: Number(mrpQty),
        warehouseId: mrpWarehouseId,
      });
      setMrpLines(result.lines);
      setMessage(
        t('manufacturing.mrp.ranManual', {
          lines: result.lines.length,
          net: result.lines.filter((l) => l.netQuantity > 1e-9).length,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateMrpPo() {
    if (!mrpVendorId) {
      setError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = mrpNetLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(mrpUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError(t('manufacturing.mrp.noNet'));
      return;
    }
    setBusyId('mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: mrpVendorId,
        lines,
      });
      const skipped = result.skippedMakePartItemIds?.length
        ? t('manufacturing.mrp.skippedMake', {
            n: result.skippedMakePartItemIds.length,
          })
        : '';
      setMessage(
        t('manufacturing.mrp.draftPoCreated', {
          number: result.purchaseOrder.number,
          skipped,
        }),
      );
      setMrpLines([]);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunDemandMrp(event: SubmitEvent) {
    event.preventDefault();
    if (!demandIncludeWo && !demandIncludeSo) {
      setError(t('manufacturing.mrp.selectSource'));
      return;
    }
    setBusyId('demand-mrp-run');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.demandNetRequirements({
        warehouseId: demandWarehouseId,
        includeWorkOrders: demandIncludeWo,
        includeSalesOrders: demandIncludeSo,
      });
      setDemandLines(result.lines);
      setDemandMeta({
        workOrderCount: result.workOrderCount,
        salesOrderCount: result.salesOrderCount,
      });
      const buyable = result.lines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ).length;
      setMessage(
        t('manufacturing.mrp.ranDemand', {
          wo: result.workOrderCount,
          so: result.salesOrderCount,
          lines: result.lines.length,
          buyable,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateDemandMrpPo() {
    if (!demandVendorId) {
      setError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = demandBuyLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(demandUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError(t('manufacturing.mrp.noBuyableNet'));
      return;
    }
    setBusyId('demand-mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: demandVendorId,
        lines,
      });
      setMessage(
        t('manufacturing.mrp.demandDraftPoCreated', {
          number: result.purchaseOrder.number,
        }),
      );
      setDemandLines([]);
      setDemandMeta(null);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runWoAction(
    id: string,
    action: 'submit' | 'issue' | 'complete' | 'cancel' | 'delete',
    wo?: WorkOrderDto,
  ) {
    setBusyId(`${action}-${id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'submit') {
        const updated = await workOrderApi.submit(id);
        setMessage(
          t('inventory.transfer.submitted', { number: updated.number }),
        );
      } else if (action === 'issue') {
        if (!wo) throw new Error(t('manufacturing.workOrder.missing'));
        const lines = wo.lines
          .map((line) => ({
            workOrderLineId: line.id,
            quantity: Math.round((line.requiredQuantity - line.issuedQuantity) * 10000) / 10000,
          }))
          .filter((line) => line.quantity > 0);
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noIssuable'));
        }
        const updated = await workOrderApi.issue(id, { lines });
        setMessage(t('manufacturing.workOrder.issued', { number: updated.number }));
      } else if (action === 'complete') {
        const raw = completeQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.completeQtyRequired'));
        }
        const updated = await workOrderApi.complete(id, { quantity });
        setMessage(
          t('manufacturing.workOrder.completed', {
            number: updated.number,
            quantity,
          }),
        );
        setCompleteQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'cancel') {
        if (!window.confirm(t('manufacturing.workOrder.confirmCancel'))) return;
        const updated = await workOrderApi.cancel(id);
        setMessage(t('inventory.docCancelled', { number: updated.number }));
      } else {
        if (!window.confirm(t('manufacturing.workOrder.confirmDeleteDraft')))
          return;
        await workOrderApi.delete(id);
        setMessage(t('manufacturing.workOrder.draftDeleted'));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>{t('manufacturing.pageTitle')}</h1>
            <p className="lede">{t('manufacturing.pageLedeShort')}</p>
          </div>
        </div>
        <StatusBanner
          error={error}
          message={message}
          loading={t('manufacturing.loading')}
        />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('manufacturing.pageTitle')}</h1>
          <p className="lede">{t('manufacturing.pageLede')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? t('manufacturing.loading') : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.bom.title')}</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitBom}>
          <label>
            {t('common.encoding')}
            <Input
              className="field"
              value={bomCode}
              onChange={(e) => setBomCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              className="field"
              value={bomName}
              onChange={(e) => setBomName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('manufacturing.finished')}
            <NativeSelect
              className="w-full"
              value={bomItemId}
              onChange={(e) => setBomItemId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('manufacturing.bom.selectFinished')}
              </NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('manufacturing.bom.outputQty')}
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={bomOutputQty}
              onChange={(e) => setBomOutputQty(e.target.value)}
              required
            />
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="bom-active"
              checked={bomActive}
              onCheckedChange={(checked) => setBomActive(checked === true)}
            />
            <FieldLabel htmlFor="bom-active">
              {t('manufacturing.bom.setActive')}
            </FieldLabel>
          </Field>
          <label>
            {t('manufacturing.bom.explosionMode')}
            <NativeSelect
              className="w-full"
              value={bomExplosionMode}
              onChange={(e) =>
                setBomExplosionMode(e.target.value as BomExplosionMode)
              }
            >
              <NativeSelectOption value={BomExplosionMode.LEAF}>
                {t('manufacturing.bom.mode.leaf')}
              </NativeSelectOption>
              <NativeSelectOption value={BomExplosionMode.STOP_AT_MAKE}>
                {t('manufacturing.bom.mode.stopAtMake')}
              </NativeSelectOption>
            </NativeSelect>
          </label>

          <div className="col-span-full space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">
                {t('manufacturing.bom.linesHint')}
              </h3>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setBomLines((prev) => [
                    ...prev,
                    { componentItemId: '', quantity: '1' },
                  ])
                }
              >
                {t('manufacturing.bom.addLine')}
              </Button>
            </div>
            {bomLines.map((line, index) => (
              <div key={index} className="form-grid">
                <label>
                  {t('manufacturing.component')}
                  <NativeSelect
                    className="w-full"
                    value={line.componentItemId}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, componentItemId: e.target.value }
                            : row,
                        ),
                      )
                    }
                    required
                  >
                    <NativeSelectOption value="">
                      {t('manufacturing.bom.selectComponent')}
                    </NativeSelectOption>
                    {items
                      .filter((item) => item.id !== bomItemId)
                      .map((item) => (
                        <NativeSelectOption key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                          {itemsWithActiveBom.has(item.id)
                            ? t('manufacturing.bom.hasBomSuffix')
                            : ''}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </label>
                <label>
                  {t('manufacturing.bom.qty')}
                  <Input
                    className="field"
                    type="number"
                    min="0.0001"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, quantity: e.target.value } : row,
                        ),
                      )
                    }
                    required
                  />
                </label>
                <div className="form-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={bomLines.length <= 1}
                    onClick={() =>
                      setBomLines((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    {t('manufacturing.bom.removeLine')}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="form-actions col-span-full">
            <Button
              type="submit"
              disabled={
                busyId === 'create-bom' ||
                (editingBomId != null && busyId === `bom-edit-${editingBomId}`)
              }
            >
              {editingBomId
                ? t('manufacturing.bom.save')
                : t('manufacturing.bom.create')}
            </Button>
            {editingBomId ? (
              <Button type="button" variant="secondary" onClick={resetBomForm}>
                {t('manufacturing.bom.cancelEdit')}
              </Button>
            ) : null}
          </div>
        </form>

        {loading && !boms.length ? (
          <TableSkeleton />
        ) : boms.length === 0 ? (
          <p className="status-msg">{t('manufacturing.bom.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead className="num">{t('manufacturing.bom.col.output')}</TableHead>
                <TableHead>{t('manufacturing.bom.col.explosion')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('manufacturing.component')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {boms.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {itemMap.get(row.itemId)?.sku ?? row.itemId}
                  </TableCell>
                  <TableCell className="num">{row.outputQuantity}</TableCell>
                  <TableCell>
                    {row.explosionMode === BomExplosionMode.STOP_AT_MAKE
                      ? 'STOP_AT_MAKE'
                      : 'LEAF'}
                  </TableCell>
                  <TableCell>
                    {row.isActive ? (
                      <StatusBadge status="ACTIVE" />
                    ) : (
                      <StatusBadge status="INACTIVE" />
                    )}
                  </TableCell>
                  <TableCell>
                    {row.lines
                      .map(
                        (line) =>
                          `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId}x${line.quantity}`,
                      )
                      .join(', ')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId != null}
                        onClick={() => startEditBom(row)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `bom-del-${row.id}`}
                        onClick={() => void onDeleteBom(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.mrp.title')}</h2>
        </div>
        <p className="status-msg mb-3">{t('manufacturing.mrp.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onRunMrp}>
          <label>
            {t('manufacturing.mrp.activeBom')}
            <NativeSelect
              className="w-full"
              value={mrpBomId}
              onChange={(e) => setMrpBomId(e.target.value)}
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
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              className="w-full"
              value={mrpWarehouseId}
              onChange={(e) => setMrpWarehouseId(e.target.value)}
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
          </label>
          <label>
            {t('manufacturing.mrp.demandQty')}
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={mrpQty}
              onChange={(e) => setMrpQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'mrp-run'}>
              {t('manufacturing.mrp.runManual')}
            </Button>
          </div>
        </form>

        {mrpLines.length > 0 ? (
          <>
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.gross')}</TableHead>
                  <TableHead className="num">{t('inventory.available')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.openPo')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.net')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mrpLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                {t('inventory.vendor')}
                <NativeSelect
                  className="w-full"
                  value={mrpVendorId}
                  onChange={(e) => setMrpVendorId(e.target.value)}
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
              </label>
              <label>
                {t('manufacturing.mrp.unitPrice')}
                <Input
                  className="field"
                  type="number"
                  min="0"
                  step="any"
                  value={mrpUnitPrice}
                  onChange={(e) => setMrpUnitPrice(e.target.value)}
                />
              </label>
              <div className="form-actions col-span-full">
                <Button
                  type="button"
                  disabled={busyId === 'mrp-po' || mrpNetLines.length === 0}
                  onClick={() => void onCreateMrpPo()}
                >
                  {t('manufacturing.mrp.createDraftPo', {
                    n: mrpNetLines.length,
                  })}
                </Button>
              </div>
            </div>
          </>
        ) : null}

        <h3 className="mb-2 mt-6 text-sm font-medium">
          {t('manufacturing.mrp.demandDrivenTitle')}
        </h3>
        <form className="form-grid mb-4" onSubmit={onRunDemandMrp}>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              className="w-full"
              value={demandWarehouseId}
              onChange={(e) => setDemandWarehouseId(e.target.value)}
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
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-wo"
              checked={demandIncludeWo}
              onCheckedChange={(checked) => setDemandIncludeWo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-wo">
              {t('manufacturing.mrp.includeOpenWo')}
            </FieldLabel>
          </Field>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-so"
              checked={demandIncludeSo}
              onCheckedChange={(checked) => setDemandIncludeSo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-so">
              {t('manufacturing.mrp.includeOpenSo')}
            </FieldLabel>
          </Field>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'demand-mrp-run'}>
              {t('manufacturing.mrp.runDemand')}
            </Button>
          </div>
        </form>

        {demandLines.length > 0 ? (
          <>
            {demandMeta ? (
              <p className="status-msg mb-2">
                {t('manufacturing.mrp.demandSourceMeta', {
                  wo: demandMeta.workOrderCount,
                  so: demandMeta.salesOrderCount,
                })}
              </p>
            ) : null}
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead>{t('common.type')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.gross')}</TableHead>
                  <TableHead className="num">{t('inventory.available')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.openPo')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.net')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {demandLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell>
                      {line.hasActiveBom
                        ? t('manufacturing.mrp.make')
                        : t('manufacturing.mrp.buy')}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                {t('inventory.vendor')}
                <NativeSelect
                  className="w-full"
                  value={demandVendorId}
                  onChange={(e) => setDemandVendorId(e.target.value)}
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
              </label>
              <label>
                {t('manufacturing.mrp.unitPrice')}
                <Input
                  className="field"
                  type="number"
                  min="0"
                  step="any"
                  value={demandUnitPrice}
                  onChange={(e) => setDemandUnitPrice(e.target.value)}
                />
              </label>
              <div className="form-actions col-span-full">
                <Button
                  type="button"
                  disabled={
                    busyId === 'demand-mrp-po' || demandBuyLines.length === 0
                  }
                  onClick={() => void onCreateDemandMrpPo()}
                >
                  {t('manufacturing.mrp.createDemandDraftPo', {
                    n: demandBuyLines.length,
                  })}
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.workOrder.title')}</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitWorkOrder}>
          <label>
            {t('manufacturing.bom.title')}
            <NativeSelect
              className="w-full"
              value={woBomId}
              onChange={(e) => setWoBomId(e.target.value)}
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
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              className="w-full"
              value={woWarehouseId}
              onChange={(e) => setWoWarehouseId(e.target.value)}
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
          </label>
          <label>
            {t('manufacturing.workOrder.plannedQty')}
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={woPlannedQty}
              onChange={(e) => setWoPlannedQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.notes')}
            <Input
              className="field"
              value={woNotes}
              onChange={(e) => setWoNotes(e.target.value)}
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'create-wo'}>
              {t('manufacturing.workOrder.create')}
            </Button>
          </div>
        </form>

        {loading && !workOrders.length ? (
          <TableSkeleton />
        ) : workOrders.length === 0 ? (
          <p className="status-msg">{t('manufacturing.workOrder.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead>{t('inventory.warehouse')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.planned')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.completed')}
                </TableHead>
                <TableHead>{t('manufacturing.workOrder.col.issue')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workOrders.map((wo) => {
                const canIssue =
                  wo.status === WorkOrderStatus.RELEASED ||
                  wo.status === WorkOrderStatus.IN_PROGRESS;
                const canComplete = canIssue;
                const remaining = Math.round(
                  (wo.plannedQuantity - wo.completedQuantity) * 10000,
                ) / 10000;
                return (
                  <TableRow key={wo.id}>
                    <TableCell>{wo.number}</TableCell>
                    <TableCell>
                      {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                    </TableCell>
                    <TableCell>
                      {warehouseMap.get(wo.warehouseId)?.code ?? wo.warehouseId}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={wo.status} />
                    </TableCell>
                    <TableCell className="num">{wo.plannedQuantity}</TableCell>
                    <TableCell className="num">{wo.completedQuantity}</TableCell>
                    <TableCell>
                      {wo.lines
                        .map(
                          (line) =>
                            `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} ${line.issuedQuantity}/${line.requiredQuantity}`,
                        )
                        .join('; ')}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          {wo.status === WorkOrderStatus.DRAFT ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `submit-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'submit')}
                              >
                                {t('inventory.transfer.submitApproval')}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `cancel-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'cancel')}
                              >
                                {t('common.cancel')}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `delete-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'delete')}
                              >
                                {t('common.delete')}
                              </Button>
                            </>
                          ) : null}
                          {wo.status === WorkOrderStatus.PENDING_APPROVAL ||
                          wo.status === WorkOrderStatus.RELEASED ? (
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          ) : null}
                          {canIssue ? (
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `issue-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'issue', wo)}
                            >
                              {t('manufacturing.workOrder.issueRemaining')}
                            </Button>
                          ) : null}
                        </div>
                        {canComplete && remaining > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              className="field w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${remaining}`}
                              value={completeQtyById[wo.id] ?? ''}
                              onChange={(e) =>
                                setCompleteQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              disabled={busyId === `complete-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'complete')}
                            >
                              {t('manufacturing.workOrder.complete')}
                            </Button>
                          </div>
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
          page={workOrdersPage}
          totalPages={workOrdersMeta?.totalPages ?? 1}
          total={workOrdersMeta?.total ?? workOrders.length}
          busy={pageBusy}
          onChange={(page) => void loadWorkOrdersPage(page)}
        />
      </div>
    </div>
  );
}
