'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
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
  StocktakeDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, stocktakeApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from './serial-codes';

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

export function InventoryStocktakeSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [binsByWarehouse, setBinsByWarehouse] = useState<
    Record<string, WarehouseBinDto[]>
  >({});
  const [stocktakes, setStocktakes] = useState<StocktakeDto[]>([]);
  const [stocktakesPage, setStocktakesPage] = useState(1);
  const [stocktakesMeta, setStocktakesMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [refsReady, setRefsReady] = useState(false);
  const [stocktakesReady, setStocktakesReady] = useState(false);
  const hasLoaded = refsReady && stocktakesReady;
  const [pageBusy, setPageBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [stkWarehouseId, setStkWarehouseId] = useState('');
  const [stkItemId, setStkItemId] = useState('');
  const [stkCounted, setStkCounted] = useState('');
  const [stkSerials, setStkSerials] = useState('');
  const [stkReason, setStkReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingStocktakeId, setEditingStocktakeId] = useState<string | null>(
    null,
  );
  const [editCounted, setEditCounted] = useState<Record<string, string>>({});
  const [editSerials, setEditSerials] = useState<Record<string, string>>({});

  const activeItems = useMemo(
    () => items.filter((item) => item.isActive),
    [items],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );
  const binMap = useMemo(() => {
    const map = new Map<string, WarehouseBinDto>();
    for (const bins of Object.values(binsByWarehouse)) {
      for (const bin of bins) map.set(bin.id, bin);
    }
    return map;
  }, [binsByWarehouse]);

  const loadBins = useCallback(
    async (warehouseId: string) => {
      if (!warehouseId) return;
      try {
        const bins = await inventoryApi.listWarehouseBins(warehouseId);
        setBinsByWarehouse((prev) => ({ ...prev, [warehouseId]: bins }));
      } catch (err) {
        setError(formatPanelError(err, t));
      }
    },
    [t],
  );

  const refreshRefs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses] = await Promise.all([
        inventoryApi
          .listItems({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
      ]);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      const firstActive =
        nextItems.find((item) => item.isActive) ?? nextItems[0];
      const operable = nextWarehouses.filter((warehouse) => !warehouse.isTransit);
      setStkWarehouseId((value) => value || operable[0]?.id || '');
      setStkItemId((value) => value || firstActive?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setRefsReady(true);
    }
  }, [t]);

  const loadStocktakes = useCallback(
    async (page = 1) => {
      setPageBusy(true);
      try {
        const paged = await stocktakeApi.list({ page, pageSize: 20 });
        setStocktakes(paged.items);
        setStocktakesPage(page);
        setStocktakesMeta(paged.meta);
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(false);
        setStocktakesReady(true);
      }
    },
    [t],
  );

  const refresh = useCallback(async () => {
    await Promise.all([refreshRefs(), loadStocktakes(stocktakesPage)]);
  }, [loadStocktakes, refreshRefs, stocktakesPage]);

  useEffect(() => {
    void refreshRefs();
  }, [refreshRefs]);

  useEffect(() => {
    void loadStocktakes();
  }, [loadStocktakes]);

  useEffect(() => {
    if (!stkWarehouseId) return;
    void loadBins(stkWarehouseId);
  }, [loadBins, stkWarehouseId]);

  async function onCreateStocktake(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!stkWarehouseId || !stkItemId) {
      setError(t('inventory.stocktake.selectWhItem'));
      return;
    }
    const counted = stkCounted.trim() === '' ? undefined : Number(stkCounted);
    if (counted !== undefined && (!Number.isFinite(counted) || counted < 0)) {
      setError(t('inventory.stocktake.countedInvalid'));
      return;
    }
    const item = itemMap.get(stkItemId);
    let serialNumbers: string[] | undefined;
    setBusyId('create-stk');
    try {
      if (item?.serialTracked && counted !== undefined) {
        const bins = binsByWarehouse[stkWarehouseId] ?? [];
        let defaultBin = bins.find((bin) => bin.isDefault) ?? bins[0];
        if (!defaultBin) {
          const loaded = await inventoryApi.listWarehouseBins(stkWarehouseId);
          setBinsByWarehouse((prev) => ({ ...prev, [stkWarehouseId]: loaded }));
          defaultBin = loaded.find((bin) => bin.isDefault) ?? loaded[0];
        }
        let systemQty = 0;
        if (defaultBin) {
          const paged = await inventoryApi.listStockLevels({
            page: 1,
            pageSize: 1,
            itemId: stkItemId,
            warehouseId: stkWarehouseId,
            binId: defaultBin.id,
            lotCode: '',
          });
          systemQty = Number(paged.items[0]?.quantity ?? 0);
        }
        const absVariance = Math.abs(Math.round(counted - systemQty));
        serialNumbers = parseSerialCodesInput(stkSerials);
        if (absVariance > 0 && serialNumbers.length !== absVariance) {
          setError(t('inventory.serial.codesRequired'));
          return;
        }
        if (absVariance === 0) serialNumbers = undefined;
      }
      const created = await stocktakeApi.create({
        warehouseId: stkWarehouseId,
        reason: stkReason.trim() || undefined,
        lines: [
          {
            itemId: stkItemId,
            countedQuantity: counted,
            ...(serialNumbers?.length ? { serialNumbers } : {}),
          },
        ],
      });
      setMessage(t('inventory.stocktake.created', { number: created.number }));
      setStkCounted('');
      setStkSerials('');
      setStkReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runStocktakeAction(
    doc: StocktakeDto,
    action: 'submit' | 'post' | 'cancel' | 'delete' | 'refresh',
  ) {
    setBusyId(doc.id);
    setMessage(null);
    setError(null);
    try {
      if (action === 'delete') {
        if (
          !window.confirm(
            t('inventory.confirmDeleteDraft', { number: doc.number }),
          )
        ) {
          return;
        }
        await stocktakeApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        await stocktakeApi.submit(doc.id);
        setMessage(t('inventory.stocktake.submitted', { number: doc.number }));
      } else if (action === 'post') {
        await stocktakeApi.post(doc.id);
        setMessage(t('inventory.stocktake.posted', { number: doc.number }));
      } else if (action === 'refresh') {
        await stocktakeApi.refreshSystem(doc.id);
        setMessage(t('inventory.stocktake.refreshed', { number: doc.number }));
      } else {
        await stocktakeApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      setEditingStocktakeId(null);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function startEditStocktakeCounts(doc: StocktakeDto) {
    const qtys: Record<string, string> = {};
    const serials: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] =
        line.countedQuantity == null ? '' : String(line.countedQuantity);
      serials[line.id] = (line.serialNumbers ?? []).join('\n');
    }
    setEditingStocktakeId(doc.id);
    setEditCounted(qtys);
    setEditSerials(serials);
    void loadBins(doc.warehouseId);
  }

  async function onSaveStocktakeCounts(event: SubmitEvent) {
    event.preventDefault();
    if (!editingStocktakeId) return;
    const doc = stocktakes.find((row) => row.id === editingStocktakeId);
    if (!doc) return;
    setBusyId(doc.id);
    setMessage(null);
    setError(null);
    try {
      const lines = doc.lines.map((line) => {
        const raw = editCounted[line.id]?.trim() ?? '';
        const countedQuantity = raw === '' ? undefined : Number(raw);
        if (
          countedQuantity !== undefined &&
          (!Number.isFinite(countedQuantity) || countedQuantity < 0)
        ) {
          throw new Error(t('inventory.stocktake.countedInvalid'));
        }
        const item = itemMap.get(line.itemId);
        let serialNumbers: string[] | undefined;
        if (item?.serialTracked && countedQuantity !== undefined) {
          const absVariance = Math.abs(
            Math.round(countedQuantity - Number(line.systemQuantity)),
          );
          serialNumbers = parseSerialCodesInput(editSerials[line.id]);
          if (absVariance > 0 && serialNumbers.length !== absVariance) {
            throw new Error(t('inventory.serial.codesRequired'));
          }
          if (absVariance === 0) serialNumbers = undefined;
        }
        return {
          itemId: line.itemId,
          binId: line.binId,
          lotCode: line.lotCode,
          countedQuantity,
          ...(serialNumbers?.length ? { serialNumbers } : {}),
        };
      });
      await stocktakeApi.update(doc.id, { lines });
      setEditingStocktakeId(null);
      setEditSerials({});
      setMessage(t('inventory.stocktake.countsSaved', { number: doc.number }));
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
        <StatusBanner
          error={error}
          message={message}
          loading={t('inventory.loading')}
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
        <h2>{t('inventory.stocktake.title')}</h2>
        <p className="status-msg mt-0">{t('inventory.stocktake.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateStocktake}>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              name="stkWarehouseId"
              className="w-full"
              value={stkWarehouseId}
              onChange={(e) => setStkWarehouseId(e.target.value)}
              required
            >
              {fulfillmentWarehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="stkItemId"
              className="w-full"
              value={stkItemId}
              onChange={(e) => setStkItemId(e.target.value)}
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
            {t('inventory.stocktake.countedQty')}
            <Input
              name="stkCounted"
              value={stkCounted}
              onChange={(e) => setStkCounted(e.target.value)}
              placeholder={t('inventory.stocktake.countedPlaceholder')}
            />
          </label>
          {itemMap.get(stkItemId)?.serialTracked ? (
            <label className="col-span-full">
              {t('inventory.serial.codesLabel')}
              <Textarea
                name="stkSerials"
                className="min-h-16 font-mono text-xs"
                value={stkSerials}
                onChange={(e) => setStkSerials(e.target.value)}
                placeholder={t('inventory.serial.codesPlaceholder')}
              />
            </label>
          ) : null}
          <label>
            {t('inventory.reason')}
            <Input
              name="stkReason"
              value={stkReason}
              onChange={(e) => setStkReason(e.target.value)}
              maxLength={200}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-stk'}>
              {t('inventory.stocktake.create')}
            </Button>
          </div>
        </form>
        {stocktakes.length === 0 ? (
          <p className="status-msg">{t('inventory.stocktake.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('inventory.warehouse')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stocktakes.map((doc) => {
                const warehouse = warehouseMap.get(doc.warehouseId);
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    const counted =
                      line.countedQuantity == null
                        ? '—'
                        : String(line.countedQuantity);
                    return t('inventory.stocktake.lineSummary', {
                      sku: item?.sku ?? 'item',
                      sys: line.systemQuantity,
                      counted,
                      var: line.variance,
                    });
                  })
                  .join(', ');
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>
                      {warehouse ? warehouse.code : shortId(doc.warehouseId)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{summary || '—'}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => startEditStocktakeCounts(doc)}
                            >
                              {t('inventory.stocktake.enterCounts')}
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() =>
                                void runStocktakeAction(doc, 'refresh')
                              }
                            >
                              {t('inventory.stocktake.refreshSystem')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() =>
                                void runStocktakeAction(doc, 'submit')
                              }
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() =>
                                void runStocktakeAction(doc, 'delete')
                              }
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'COUNTED' ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runStocktakeAction(doc, 'post')}
                          >
                            {t('inventory.stocktake.post')}
                          </Button>
                        ) : null}
                        {doc.status === 'DRAFT' || doc.status === 'COUNTED' ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() =>
                              void runStocktakeAction(doc, 'cancel')
                            }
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
        {editingStocktakeId ? (
          <form className="form-grid mt-4" onSubmit={onSaveStocktakeCounts}>
            <p className="status-msg m-0">
              {t('inventory.stocktake.editCounts')}
            </p>
            {(
              stocktakes.find((row) => row.id === editingStocktakeId)?.lines ??
              []
            ).map((line) => {
              const item = itemMap.get(line.itemId);
              const serialTracked = Boolean(item?.serialTracked);
              return (
                <div key={line.id} className="col-span-full grid gap-2">
                  <label>
                    {t('inventory.stocktake.systemQtyLabel', {
                      sku: item?.sku ?? shortId(line.itemId),
                      qty: line.systemQuantity,
                    })}
                    {' · '}
                    {t('inventory.bin')}{' '}
                    {binMap.get(line.binId)?.code ?? shortId(line.binId)}
                    {' · '}
                    {t('inventory.lot')} {line.lotCode || '—'}
                    <Input
                      name="editCounted"
                      value={editCounted[line.id] ?? ''}
                      onChange={(e) =>
                        setEditCounted((prev) => ({
                          ...prev,
                          [line.id]: e.target.value,
                        }))
                      }
                    />
                  </label>
                  {serialTracked ? (
                    <label>
                      {t('inventory.serial.codesLabel')}
                      <Textarea
                        name={`editSerials-${line.id}`}
                        className="min-h-16 font-mono text-xs"
                        value={editSerials[line.id] ?? ''}
                        onChange={(e) =>
                          setEditSerials((prev) => ({
                            ...prev,
                            [line.id]: e.target.value,
                          }))
                        }
                        placeholder={t('inventory.serial.codesPlaceholder')}
                      />
                    </label>
                  ) : null}
                </div>
              );
            })}
            <div className="form-actions">
              <Button type="submit" disabled={busyId === editingStocktakeId}>
                {t('inventory.stocktake.saveCounts')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditingStocktakeId(null);
                  setEditSerials({});
                }}
              >
                {t('common.close')}
              </Button>
            </div>
          </form>
        ) : null}
        <Pager
          page={stocktakesPage}
          totalPages={stocktakesMeta?.totalPages ?? 1}
          total={stocktakesMeta?.total ?? stocktakes.length}
          busy={pageBusy}
          onChange={(page) => void loadStocktakes(page)}
        />
      </div>
    </>
  );
}
