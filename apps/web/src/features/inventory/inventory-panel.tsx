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

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
} from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import type {
  ItemDto,
  ListStockMovementsQuery,
  LotDto,
  PageMeta,
  ReorderSuggestionDto,
  StockLevelDto,
  StockMovementDto,
  StocktakeDto,
  StockTransferDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { LotStatus } from '@silky/common';
import {
  ApiError,
  inventoryApi,
  purchaseApi,
  stocktakeApi,
  stockTransferOrderApi,
} from '../../lib/api';
import { StatusBadge } from '../../components/status-badge';

const MOVEMENT_TYPES = ['INBOUND', 'OUTBOUND', 'ADJUSTMENT', 'TRANSFER'] as const;
const LOT_STATUSES = [
  LotStatus.ACTIVE,
  LotStatus.QUARANTINE,
  LotStatus.EXPIRED,
  LotStatus.CLOSED,
] as const;
type MovementTypeFilter = (typeof MOVEMENT_TYPES)[number] | '';
type InitialLoadKey =
  | 'masters'
  | 'bins'
  | 'lots'
  | 'levels'
  | 'reorder'
  | 'movements'
  | 'stocktakes'
  | 'transfers';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

/** date input (YYYY-MM-DD) → ISO bounds for occurredAt filter */
function dayStartIso(date: string): string | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function dayEndIso(date: string): string | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T23:59:59.999`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function InventoryPanel() {
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [levels, setLevels] = useState<StockLevelDto[]>([]);
  const [movements, setMovements] = useState<StockMovementDto[]>([]);
  const [movementMeta, setMovementMeta] = useState<PageMeta | null>(null);
  const [movementPage, setMovementPage] = useState(1);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);
  const pendingInitialLoads = useRef<Set<InitialLoadKey>>(
    new Set([
      'masters',
      'bins',
      'lots',
      'levels',
      'reorder',
      'movements',
      'stocktakes',
      'transfers',
    ]),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [filterItemId, setFilterItemId] = useState('');
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterType, setFilterType] = useState<MovementTypeFilter>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [showDeletedItems, setShowDeletedItems] = useState(false);
  const [showDeletedWarehouses, setShowDeletedWarehouses] = useState(false);

  const [sku, setSku] = useState('');
  const [itemName, setItemName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [category, setCategory] = useState('');
  const [safetyStock, setSafetyStock] = useState('');
  const [reorderPoint, setReorderPoint] = useState('');

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editSku, setEditSku] = useState('');
  const [editName, setEditName] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editSafetyStock, setEditSafetyStock] = useState('');
  const [editReorderPoint, setEditReorderPoint] = useState('');
  const [editActive, setEditActive] = useState(true);

  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [editWhCode, setEditWhCode] = useState('');
  const [editWhName, setEditWhName] = useState('');

  const [levelItemId, setLevelItemId] = useState('');
  const [levelWarehouseId, setLevelWarehouseId] = useState('');

  const [reorderSuggestions, setReorderSuggestions] = useState<ReorderSuggestionDto[]>([]);
  const [reorderWarehouseId, setReorderWarehouseId] = useState('');
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [reorderVendorId, setReorderVendorId] = useState('');
  const [selectedReorderIds, setSelectedReorderIds] = useState<Record<string, boolean>>({});
  const [reorderQtyByItem, setReorderQtyByItem] = useState<Record<string, string>>({});
  const [reorderPriceByItem, setReorderPriceByItem] = useState<Record<string, string>>({});

  const [adjustItemId, setAdjustItemId] = useState('');
  const [adjustWarehouseId, setAdjustWarehouseId] = useState('');
  const [adjustBinId, setAdjustBinId] = useState('');
  const [adjustLotCode, setAdjustLotCode] = useState('');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');
  const [binsByWarehouse, setBinsByWarehouse] = useState<Record<string, WarehouseBinDto[]>>(
    {},
  );
  const [binWarehouseId, setBinWarehouseId] = useState('');
  const [binCode, setBinCode] = useState('');
  const [binName, setBinName] = useState('');

  const [lots, setLots] = useState<LotDto[]>([]);
  const [showDeletedLots, setShowDeletedLots] = useState(false);
  const [lotFilterItemId, setLotFilterItemId] = useState('');
  const [lotItemId, setLotItemId] = useState('');
  const [lotCode, setLotCode] = useState('');
  const [lotExpiryDate, setLotExpiryDate] = useState('');
  const [lotStatus, setLotStatus] = useState<LotStatus>(LotStatus.ACTIVE);
  const [lotNotes, setLotNotes] = useState('');
  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [editLotCode, setEditLotCode] = useState('');
  const [editLotExpiryDate, setEditLotExpiryDate] = useState('');
  const [editLotStatus, setEditLotStatus] = useState<LotStatus>(LotStatus.ACTIVE);
  const [editLotNotes, setEditLotNotes] = useState('');

  const [transferItemId, setTransferItemId] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferReason, setTransferReason] = useState('');
  const [transferOrders, setTransferOrders] = useState<StockTransferDto[]>([]);
  const [receiveQtyByLine, setReceiveQtyByLine] = useState<Record<string, string>>({});
  const [instantItemId, setInstantItemId] = useState('');
  const [instantFromId, setInstantFromId] = useState('');
  const [instantToId, setInstantToId] = useState('');
  const [instantQty, setInstantQty] = useState('1');

  const [stocktakes, setStocktakes] = useState<StocktakeDto[]>([]);
  const [stkWarehouseId, setStkWarehouseId] = useState('');
  const [stkItemId, setStkItemId] = useState('');
  const [stkCounted, setStkCounted] = useState('');
  const [stkReason, setStkReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingStocktakeId, setEditingStocktakeId] = useState<string | null>(null);
  const [editCounted, setEditCounted] = useState<Record<string, string>>({});

  const completeInitialLoad = useCallback((key: InitialLoadKey) => {
    if (!pendingInitialLoads.current.delete(key)) return;
    if (pendingInitialLoads.current.size === 0) setInitialLoadComplete(true);
  }, []);

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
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
  const adjustBins = binsByWarehouse[adjustWarehouseId] ?? [];
  const adjustLotSuggestions = useMemo(
    () => lots.filter((lot) => lot.itemId === adjustItemId),
    [lots, adjustItemId],
  );

  const loadBins = useCallback(async (warehouseId: string) => {
    if (!warehouseId) return;
    try {
      const bins = await inventoryApi.listWarehouseBins(warehouseId);
      setBinsByWarehouse((prev) => ({ ...prev, [warehouseId]: bins }));
    } catch (err) {
      setError(errMessage(err));
    }
  }, []);

  const loadMovements = useCallback(async () => {
    setMovementsLoading(true);
    try {
      const paged = await inventoryApi.listMovements({
        page: movementPage,
        pageSize: 20,
        itemId: filterItemId || undefined,
        warehouseId: filterWarehouseId || undefined,
        type: filterType
          ? (filterType as NonNullable<ListStockMovementsQuery['type']>)
          : undefined,
        from: dayStartIso(filterFrom),
        to: dayEndIso(filterTo),
      });
      setMovements(paged.items);
      setMovementMeta(paged.meta);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setMovementsLoading(false);
      completeInitialLoad('movements');
    }
  }, [
    completeInitialLoad,
    filterFrom,
    filterItemId,
    filterTo,
    filterType,
    filterWarehouseId,
    movementPage,
  ]);

  const loadLevels = useCallback(async () => {
    try {
      const nextLevels = await inventoryApi.listStockLevels({
        itemId: levelItemId || undefined,
        warehouseId: levelWarehouseId || undefined,
      });
      setLevels(nextLevels);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      completeInitialLoad('levels');
    }
  }, [completeInitialLoad, levelItemId, levelWarehouseId]);

  const loadReorderSuggestions = useCallback(async () => {
    try {
      const next = await inventoryApi.listReorderSuggestions({
        warehouseId: reorderWarehouseId || undefined,
      });
      setReorderSuggestions(next);
      setSelectedReorderIds((prev) => {
        const keep: Record<string, boolean> = {};
        for (const row of next) {
          if (prev[row.itemId]) keep[row.itemId] = true;
        }
        return keep;
      });
      setReorderQtyByItem((prev) => {
        const nextMap: Record<string, string> = {};
        for (const row of next) {
          nextMap[row.itemId] = prev[row.itemId] ?? String(row.suggestedQuantity);
        }
        return nextMap;
      });
      setReorderPriceByItem((prev) => {
        const nextMap: Record<string, string> = {};
        for (const row of next) {
          nextMap[row.itemId] = prev[row.itemId] ?? '0';
        }
        return nextMap;
      });
    } catch (err) {
      setError(errMessage(err));
    } finally {
      completeInitialLoad('reorder');
    }
  }, [completeInitialLoad, reorderWarehouseId]);

  const refreshMasters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, nextVendors] = await Promise.all([
        inventoryApi.listItems({ deletedOnly: showDeletedItems || undefined }),
        inventoryApi.listWarehouses({ deletedOnly: showDeletedWarehouses || undefined }),
        purchaseApi.listVendors(),
      ]);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);
      setReorderVendorId((value) => value || nextVendors[0]?.id || '');
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setAdjustItemId((value) => value || firstActive?.id || '');
      setTransferItemId((value) => value || firstActive?.id || '');
      setInstantItemId((value) => value || firstActive?.id || '');
      setLotItemId((value) => value || firstActive?.id || '');
      const operable = nextWarehouses.filter((warehouse) => !warehouse.isTransit);
      setAdjustWarehouseId((value) => value || operable[0]?.id || '');
      setStkWarehouseId((value) => value || operable[0]?.id || '');
      setStkItemId((value) => value || firstActive?.id || '');
      setBinWarehouseId((value) => value || operable[0]?.id || '');
      setFromWarehouseId((value) => value || operable[0]?.id || '');
      setToWarehouseId((value) => value || operable[1]?.id || operable[0]?.id || '');
      setInstantFromId((value) => value || operable[0]?.id || '');
      setInstantToId((value) => value || operable[1]?.id || operable[0]?.id || '');
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
      completeInitialLoad('masters');
    }
  }, [
    completeInitialLoad,
    showDeletedItems,
    showDeletedWarehouses,
  ]);

  const loadStocktakes = useCallback(async () => {
    try {
      const paged = await stocktakeApi.list({ page: 1, pageSize: 20 });
      setStocktakes(paged.items);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      completeInitialLoad('stocktakes');
    }
  }, [completeInitialLoad]);

  const loadTransferOrders = useCallback(async () => {
    try {
      const paged = await stockTransferOrderApi.list({ page: 1, pageSize: 20 });
      setTransferOrders(paged.items);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      completeInitialLoad('transfers');
    }
  }, [completeInitialLoad]);

  const loadLots = useCallback(async () => {
    try {
      const next = await inventoryApi.listLots({
        itemId: lotFilterItemId || undefined,
        deletedOnly: showDeletedLots || undefined,
      });
      setLots(next);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      completeInitialLoad('lots');
    }
  }, [completeInitialLoad, lotFilterItemId, showDeletedLots]);

  const refresh = useCallback(async () => {
    await Promise.all([
      refreshMasters(),
      loadLots(),
      loadLevels(),
      loadReorderSuggestions(),
      loadMovements(),
      loadStocktakes(),
      loadTransferOrders(),
    ]);
  }, [
    loadLevels,
    loadLots,
    loadMovements,
    loadReorderSuggestions,
    loadStocktakes,
    loadTransferOrders,
    refreshMasters,
  ]);

  useEffect(() => {
    void refreshMasters();
  }, [refreshMasters]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  useEffect(() => {
    void loadLevels();
  }, [loadLevels]);

  useEffect(() => {
    void loadReorderSuggestions();
  }, [loadReorderSuggestions]);

  useEffect(() => {
    void loadStocktakes();
  }, [loadStocktakes]);

  useEffect(() => {
    void loadTransferOrders();
  }, [loadTransferOrders]);

  useEffect(() => {
    void loadLots();
  }, [loadLots]);

  useEffect(() => {
    if (!binWarehouseId && warehouses[0]) {
      setBinWarehouseId(warehouses[0].id);
      return;
    }
    if (!binWarehouseId && warehouses.length === 0) {
      completeInitialLoad('bins');
    }
  }, [binWarehouseId, completeInitialLoad, warehouses]);

  useEffect(() => {
    if (!binWarehouseId) return;
    void (async () => {
      await loadBins(binWarehouseId);
      completeInitialLoad('bins');
    })();
  }, [binWarehouseId, completeInitialLoad, loadBins]);

  useEffect(() => {
    if (!adjustWarehouseId) return;
    void loadBins(adjustWarehouseId);
  }, [adjustWarehouseId, loadBins]);

  useEffect(() => {
    const bins = binsByWarehouse[adjustWarehouseId];
    if (!bins?.length) return;
    const def = bins.find((b) => b.isDefault) ?? bins[0];
    if (def && (!adjustBinId || !bins.some((b) => b.id === adjustBinId))) {
      setAdjustBinId(def.id);
    }
  }, [adjustWarehouseId, adjustBinId, binsByWarehouse]);

  function setMovementFilter<T>(setter: (value: T) => void, value: T) {
    setter(value);
    setMovementPage(1);
  }

  function startEditItem(item: ItemDto) {
    setEditingItemId(item.id);
    setEditSku(item.sku);
    setEditName(item.name);
    setEditUnit(item.unit);
    setEditCategory(item.category ?? '');
    setEditSafetyStock(item.safetyStock == null ? '' : String(item.safetyStock));
    setEditReorderPoint(item.reorderPoint == null ? '' : String(item.reorderPoint));
    setEditActive(item.isActive);
  }

  function parseOptionalQty(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return Number(trimmed);
  }

  async function onCreatePoFromReorder() {
    setMessage(null);
    setError(null);
    if (!reorderVendorId) {
      setError('请选择供应商');
      return;
    }
    const lines = reorderSuggestions
      .filter((row) => selectedReorderIds[row.itemId])
      .map((row) => ({
        itemId: row.itemId,
        quantity: Number(reorderQtyByItem[row.itemId] ?? row.suggestedQuantity),
        unitPrice: Number(reorderPriceByItem[row.itemId] ?? 0),
      }));
    if (lines.length === 0) {
      setError('请至少勾选一行补货建议');
      return;
    }
    if (lines.some((line) => !(line.quantity > 0) || Number.isNaN(line.unitPrice) || line.unitPrice < 0)) {
      setError('勾选行数量须为正数，单价须为非负数');
      return;
    }
    setBusyId('reorder-po');
    try {
      const order = await purchaseApi.createOrder({
        vendorId: reorderVendorId,
        lines,
      });
      setSelectedReorderIds({});
      setMessage(`已根据补货建议创建采购单 ${order.number}（DRAFT）`);
      await loadReorderSuggestions();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function startEditWarehouse(warehouse: WarehouseDto) {
    setEditingWhId(warehouse.id);
    setEditWhCode(warehouse.code);
    setEditWhName(warehouse.name);
  }

  async function onCreateItem(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.createItem({
        sku: sku.trim(),
        name: itemName.trim(),
        unit: unit.trim() || 'kg',
        category: category.trim() || undefined,
        safetyStock: parseOptionalQty(safetyStock),
        reorderPoint: parseOptionalQty(reorderPoint),
      });
      setSku('');
      setItemName('');
      setCategory('');
      setSafetyStock('');
      setReorderPoint('');
      setMessage('物料已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateItem(event: SubmitEvent) {
    event.preventDefault();
    if (!editingItemId) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.updateItem(editingItemId, {
        sku: editSku.trim(),
        name: editName.trim(),
        unit: editUnit.trim(),
        category: editCategory.trim() || null,
        safetyStock: parseOptionalQty(editSafetyStock),
        reorderPoint: parseOptionalQty(editReorderPoint),
        isActive: editActive,
      });
      setEditingItemId(null);
      setMessage('物料已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateWarehouse(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.createWarehouse({
        code: whCode.trim(),
        name: whName.trim(),
      });
      setWhCode('');
      setWhName('');
      setMessage('仓库已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateWarehouse(event: SubmitEvent) {
    event.preventDefault();
    if (!editingWhId) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.updateWarehouse(editingWhId, {
        code: editWhCode.trim(),
        name: editWhName.trim(),
      });
      setEditingWhId(null);
      setMessage('仓库已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }


  async function onRestoreItem(item: ItemDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreItem(item.id);
      setMessage('物料已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreWarehouse(warehouse: WarehouseDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreWarehouse(warehouse.id);
      setMessage('仓库已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteItem(item: ItemDto) {
    if (!window.confirm(`确认删除物料 ${item.sku}？有库存或未结单据时会被拒绝。`)) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteItem(item.id);
      if (editingItemId === item.id) setEditingItemId(null);
      setMessage('物料已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteWarehouse(warehouse: WarehouseDto) {
    if (!window.confirm(`确认删除仓库 ${warehouse.code}？有库存时会被拒绝。`)) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteWarehouse(warehouse.id);
      if (editingWhId === warehouse.id) setEditingWhId(null);
      setMessage('仓库已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateStocktake(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!stkWarehouseId || !stkItemId) {
      setError('请选择盘点仓库与物料');
      return;
    }
    const counted =
      stkCounted.trim() === '' ? undefined : Number(stkCounted);
    if (
      counted !== undefined &&
      (!Number.isFinite(counted) || counted < 0)
    ) {
      setError('实盘数量须为非负数字');
      return;
    }
    setBusyId('create-stk');
    try {
      const created = await stocktakeApi.create({
        warehouseId: stkWarehouseId,
        reason: stkReason.trim() || undefined,
        lines: [{ itemId: stkItemId, countedQuantity: counted }],
      });
      setMessage(`盘点单 ${created.number} 已创建`);
      setStkCounted('');
      setStkReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await stocktakeApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'submit') {
        await stocktakeApi.submit(doc.id);
        setMessage(`${doc.number} 已提交（COUNTED）`);
      } else if (action === 'post') {
        await stocktakeApi.post(doc.id);
        setMessage(`${doc.number} 已过账`);
      } else if (action === 'refresh') {
        await stocktakeApi.refreshSystem(doc.id);
        setMessage(`${doc.number} 系统数量已刷新`);
      } else {
        await stocktakeApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      setEditingStocktakeId(null);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function startEditStocktakeCounts(doc: StocktakeDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = line.countedQuantity == null ? '' : String(line.countedQuantity);
    }
    setEditingStocktakeId(doc.id);
    setEditCounted(qtys);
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
          throw new Error('实盘数量须为非负数字');
        }
        return { itemId: line.itemId, countedQuantity };
      });
      await stocktakeApi.update(doc.id, { lines });
      setEditingStocktakeId(null);
      setMessage(`${doc.number} 实盘已保存`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onAdjust(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(adjustQty);
    if (!Number.isFinite(quantity) || quantity === 0) {
      setError('调整数量必须为非零数字');
      return;
    }
    const reason = adjustReason.trim();
    if (!reason) {
      setError('请填写调整原因');
      return;
    }
    try {
      await inventoryApi.adjustStock({
        itemId: adjustItemId,
        warehouseId: adjustWarehouseId,
        binId: adjustBinId || undefined,
        lotCode: adjustLotCode.trim() || undefined,
        quantity,
        reason,
      });
      setAdjustReason('');
      setMessage('库存已调整');
      await refresh();
      if (adjustWarehouseId) await loadBins(adjustWarehouseId);
      await loadLots();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateBin(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!binWarehouseId) {
      setError('请选择仓库');
      return;
    }
    const code = binCode.trim();
    if (!code) {
      setError('请填写库位编码');
      return;
    }
    try {
      await inventoryApi.createWarehouseBin(binWarehouseId, {
        code,
        name: binName.trim() || code,
      });
      setBinCode('');
      setBinName('');
      setMessage('库位已创建');
      await loadBins(binWarehouseId);
    } catch (err) {
      setError(errMessage(err));
    }
  }

  function startEditLot(lot: LotDto) {
    setEditingLotId(lot.id);
    setEditLotCode(lot.code);
    setEditLotExpiryDate(lot.expiryDate ?? '');
    setEditLotStatus(lot.status);
    setEditLotNotes(lot.notes ?? '');
  }

  async function onCreateLot(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!lotItemId) {
      setError('请选择物料');
      return;
    }
    const code = lotCode.trim();
    if (!code) {
      setError('请填写批次编码');
      return;
    }
    try {
      await inventoryApi.createLot({
        itemId: lotItemId,
        code,
        expiryDate: lotExpiryDate.trim() || null,
        status: lotStatus,
        notes: lotNotes.trim() || null,
      });
      setLotCode('');
      setLotExpiryDate('');
      setLotStatus(LotStatus.ACTIVE);
      setLotNotes('');
      setMessage('批次主档已创建');
      await loadLots();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateLot(event: SubmitEvent) {
    event.preventDefault();
    if (!editingLotId) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.updateLot(editingLotId, {
        code: editLotCode.trim(),
        expiryDate: editLotExpiryDate.trim() || null,
        status: editLotStatus,
        notes: editLotNotes.trim() || null,
      });
      setEditingLotId(null);
      setMessage('批次主档已更新');
      await loadLots();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteLot(lot: LotDto) {
    if (!window.confirm(`确认删除批次 ${lot.code}？`)) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteLot(lot.id);
      if (editingLotId === lot.id) setEditingLotId(null);
      setMessage(`批次 ${lot.code} 已删除`);
      await loadLots();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreLot(lot: LotDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreLot(lot.id);
      setMessage(`批次 ${lot.code} 已恢复`);
      await loadLots();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateTransferOrder(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(transferQty);
    if (!fromWarehouseId || !toWarehouseId || !transferItemId) {
      setError('请选择源仓、目标仓与物料');
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      setError('源仓与目标仓不能相同');
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('调拨数量必须为正数');
      return;
    }
    setBusyId('create-trf');
    try {
      const created = await stockTransferOrderApi.create({
        fromWarehouseId,
        toWarehouseId,
        reason: transferReason.trim() || undefined,
        lines: [{ itemId: transferItemId, quantity }],
      });
      setMessage(`调拨单 ${created.number} 已创建（DRAFT）`);
      setTransferReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runTransferAction(
    doc: StockTransferDto,
    action: 'submit' | 'receive' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setMessage(null);
    setError(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await stockTransferOrderApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'submit') {
        await stockTransferOrderApi.submit(doc.id);
        setMessage(`${doc.number} 已提交审批`);
      } else if (action === 'receive') {
        const linesPayload: Array<{ lineId: string; quantity: number }> = [];
        for (const line of doc.lines) {
          const remaining =
            Number(line.shippedQuantity) - Number(line.receivedQuantity);
          if (remaining <= 1e-9) continue;
          const raw = receiveQtyByLine[line.id]?.trim();
          const qty = raw === undefined || raw === '' ? remaining : Number(raw);
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error('接收数量必须为正数');
          }
          if (qty > remaining + 1e-9) {
            throw new Error('接收数量不能超过待收数量');
          }
          linesPayload.push({ lineId: line.id, quantity: qty });
        }
        if (!linesPayload.length) {
          throw new Error('没有可接收的数量');
        }
        const updated = await stockTransferOrderApi.receive(doc.id, {
          lines: linesPayload,
        });
        setReceiveQtyByLine({});
        setMessage(`${updated.number} 已接收（${updated.status}）`);
      } else {
        await stockTransferOrderApi.cancel(doc.id);
        setMessage(`${doc.number} 已取消`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onInstantTransfer(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(instantQty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('调拨数量必须为正数');
      return;
    }
    try {
      await inventoryApi.transferStock({
        itemId: instantItemId,
        fromWarehouseId: instantFromId,
        toWarehouseId: instantToId,
        quantity,
      });
      setMessage('即时调拨完成');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  if (!initialLoadComplete) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>库存</h1>
            <p className="lede">
              主数据维护、水位查看、补货建议、盘点单、手工调整与仓间调拨单。
            </p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading="加载库存…" />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>库存</h1>
          <p className="lede">
            主数据维护、水位查看、补货建议、盘点单、手工调整与仓间调拨单。
          </p>
        </div>
      </div>
      <StatusBanner error={error} message={message} loading={loading ? '刷新中…' : null} />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>物料</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-items"
              name="showDeletedItems"
              checked={showDeletedItems}
              onCheckedChange={(checked) => setShowDeletedItems(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-items">显示已删除</FieldLabel>
          </Field>
        </div>
        {loading && !initialLoadComplete && items.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>单位</TableHead>
                <TableHead>分类</TableHead>
                <TableHead className="num">安全库存</TableHead>
                <TableHead className="num">再订货点</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="mono">{item.sku}</TableCell>
                  <TableCell>{item.name}</TableCell>
                  <TableCell>{item.unit}</TableCell>
                  <TableCell>{item.category ?? '—'}</TableCell>
                  <TableCell className="num">{item.safetyStock ?? '—'}</TableCell>
                  <TableCell className="num">{item.reorderPoint ?? '—'}</TableCell>
                  <TableCell>{item.isActive ? '启用' : '停用'}</TableCell>
                  <TableCell className="flex flex-wrap gap-2">
                    {showDeletedItems ? (
                      <Button variant="secondary" onClick={() => void onRestoreItem(item)}>
                        恢复
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" onClick={() => startEditItem(item)}>
                          编辑
                        </Button>
                        <Button variant="ghost" onClick={() => void onDeleteItem(item)}>
                          删除
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!showDeletedItems ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateItem}>
          <label>
            SKU
            <Input name="sku" className="field" value={sku} onChange={(e) => setSku(e.target.value)} required />
          </label>
          <label>
            名称
            <Input name="itemName"
              className="field"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
            />
          </label>
          <label>
            单位
            <Input name="unit" className="field" value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </label>
          <label>
            分类
            <Input name="category"
              className="field"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            安全库存
            <Input name="safetyStock"
              className="field"
              type="number"
              min="0"
              step="any"
              value={safetyStock}
              onChange={(e) => setSafetyStock(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            再订货点
            <Input name="reorderPoint"
              className="field"
              type="number"
              min="0"
              step="any"
              value={reorderPoint}
              onChange={(e) => setReorderPoint(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建物料</Button>
          </div>
        </form>
        {editingItemId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateItem}>
            <label>
              SKU
              <Input name="editSku"
                className="field"
                value={editSku}
                onChange={(e) => setEditSku(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <Input name="editName"
                className="field"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </label>
            <label>
              单位
              <Input name="editUnit"
                className="field"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                required
              />
            </label>
            <label>
              分类
              <Input name="editCategory"
                className="field"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              安全库存
              <Input name="editSafetyStock"
                className="field"
                type="number"
                min="0"
                step="any"
                value={editSafetyStock}
                onChange={(e) => setEditSafetyStock(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              再订货点
              <Input name="editReorderPoint"
                className="field"
                type="number"
                min="0"
                step="any"
                value={editReorderPoint}
                onChange={(e) => setEditReorderPoint(e.target.value)}
                placeholder="可选"
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-active-item"
                name="editActive"
                checked={editActive}
                onCheckedChange={(checked) => setEditActive(checked === true)}
              />
              <FieldLabel htmlFor="edit-active-item">启用</FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">保存物料</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingItemId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>仓库</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-warehouses"
              name="showDeletedWarehouses"
              checked={showDeletedWarehouses}
              onCheckedChange={(checked) => setShowDeletedWarehouses(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-warehouses">显示已删除</FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>编码</TableHead>
              <TableHead>名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {warehouses.map((warehouse) => (
              <TableRow key={warehouse.id}>
                <TableCell className="mono">{warehouse.code}</TableCell>
                <TableCell>{warehouse.name}</TableCell>
                <TableCell>{warehouse.isTransit ? '在途' : '普通'}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  {warehouse.isTransit ? (
                    <span className="status-msg">系统仓</span>
                  ) : showDeletedWarehouses ? (
                    <Button
                      variant="secondary"
                      onClick={() => void onRestoreWarehouse(warehouse)}
                    >
                      恢复
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => startEditWarehouse(warehouse)}
                      >
                        编辑
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => void onDeleteWarehouse(warehouse)}
                      >
                        删除
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!showDeletedWarehouses ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateWarehouse}>
          <label>
            编码
            <Input name="whCode"
              className="field"
              value={whCode}
              onChange={(e) => setWhCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input name="whName"
              className="field"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建仓库</Button>
          </div>
        </form>
        {editingWhId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateWarehouse}>
            <label>
              编码
              <Input name="editWhCode"
                className="field"
                value={editWhCode}
                onChange={(e) => setEditWhCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <Input name="editWhName"
                className="field"
                value={editWhName}
                onChange={(e) => setEditWhName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存仓库</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingWhId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2>库位</h2>
        <p className="status-msg mt-0">
          建仓自动生成 DEFAULT 库位；水位按库位+批次切片。不可删除默认库位。
        </p>
        <div className="form-grid mb-3">
          <label>
            仓库
            <NativeSelect name="binWarehouseId"
              className="w-full"
              value={binWarehouseId}
              onChange={(e) => setBinWarehouseId(e.target.value)}
            >
              {fulfillmentWarehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {(binsByWarehouse[binWarehouseId] ?? []).length === 0 ? (
          <p className="status-msg">暂无库位</p>
        ) : (
          <Table className="table mb-3">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>默认</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(binsByWarehouse[binWarehouseId] ?? []).map((bin) => (
                <TableRow key={bin.id}>
                  <TableCell className="mono">{bin.code}</TableCell>
                  <TableCell>{bin.name}</TableCell>
                  <TableCell>{bin.isDefault ? '是' : '—'}</TableCell>
                  <TableCell>
                    {bin.isDefault ? (
                      '—'
                    ) : (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          void (async () => {
                            try {
                              await inventoryApi.deleteWarehouseBin(bin.warehouseId, bin.id);
                              setMessage(`库位 ${bin.code} 已删除`);
                              await loadBins(bin.warehouseId);
                            } catch (err) {
                              setError(errMessage(err));
                            }
                          })();
                        }}
                      >
                        删除
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <form className="form-grid" onSubmit={onCreateBin}>
          <label>
            编码
            <Input name="binCode"
              className="field"
              value={binCode}
              onChange={(e) => setBinCode(e.target.value)}
              required
              maxLength={64}
            />
          </label>
          <label>
            名称
            <Input name="binName"
              className="field"
              value={binName}
              onChange={(e) => setBinName(e.target.value)}
              maxLength={200}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建库位</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>批次主档</h2>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              id="show-deleted-lots"
              name="showDeletedLots"
              checked={showDeletedLots}
              onCheckedChange={(checked) => setShowDeletedLots(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-lots">显示已删除</FieldLabel>
          </label>
        </div>
        <p className="lede">
          按物料+批次码唯一；空批次仍表示无主档。入库非空批次会自动 ensure。出库暂不按状态拦截。
        </p>
        <div className="form-grid mb-3">
          <label>
            筛选物料
            <NativeSelect
              name="lotFilterItemId"
              className="w-full"
              value={lotFilterItemId}
              onChange={(e) => setLotFilterItemId(e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {lots.length === 0 ? (
          <p className="status-msg">暂无批次主档</p>
        ) : (
          <Table className="table mb-3">
            <TableHeader>
              <TableRow>
                <TableHead>物料</TableHead>
                <TableHead>批次</TableHead>
                <TableHead>到期日</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lots.map((lot) => {
                const item = itemMap.get(lot.itemId);
                return (
                  <TableRow key={lot.id}>
                    <TableCell className="mono">
                      {item ? `${item.sku}` : shortId(lot.itemId)}
                    </TableCell>
                    <TableCell className="mono">{lot.code}</TableCell>
                    <TableCell className="mono">{lot.expiryDate || '—'}</TableCell>
                    <TableCell>
                      <StatusBadge status={lot.status} />
                    </TableCell>
                    <TableCell>{lot.notes || '—'}</TableCell>
                    <TableCell className="flex flex-wrap gap-2">
                      {showDeletedLots ? (
                        <Button
                          variant="secondary"
                          onClick={() => void onRestoreLot(lot)}
                        >
                          恢复
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => startEditLot(lot)}
                          >
                            编辑
                          </Button>
                          <Button variant="ghost" onClick={() => void onDeleteLot(lot)}>
                            删除
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <form className="form-grid" onSubmit={(e) => void onCreateLot(e)}>
          <label>
            物料
            <NativeSelect
              name="lotItemId"
              className="w-full"
              value={lotItemId}
              onChange={(e) => setLotItemId(e.target.value)}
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
            批次码
            <Input
              name="lotCode"
              className="field mono"
              value={lotCode}
              onChange={(e) => setLotCode(e.target.value)}
              required
              maxLength={64}
            />
          </label>
          <label>
            到期日
            <Input
              name="lotExpiryDate"
              className="field"
              type="date"
              value={lotExpiryDate}
              onChange={(e) => setLotExpiryDate(e.target.value)}
            />
          </label>
          <label>
            状态
            <NativeSelect
              name="lotStatus"
              className="w-full"
              value={lotStatus}
              onChange={(e) => setLotStatus(e.target.value as LotStatus)}
            >
              {LOT_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            备注
            <Input
              name="lotNotes"
              className="field"
              value={lotNotes}
              onChange={(e) => setLotNotes(e.target.value)}
              maxLength={500}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建批次</Button>
          </div>
        </form>
        {editingLotId ? (
          <form className="form-grid mt-4" onSubmit={(e) => void onUpdateLot(e)}>
            <label>
              批次码
              <Input
                name="editLotCode"
                className="field mono"
                value={editLotCode}
                onChange={(e) => setEditLotCode(e.target.value)}
                required
                maxLength={64}
              />
            </label>
            <label>
              到期日
              <Input
                name="editLotExpiryDate"
                className="field"
                type="date"
                value={editLotExpiryDate}
                onChange={(e) => setEditLotExpiryDate(e.target.value)}
              />
            </label>
            <label>
              状态
              <NativeSelect
                name="editLotStatus"
                className="w-full"
                value={editLotStatus}
                onChange={(e) => setEditLotStatus(e.target.value as LotStatus)}
              >
                {LOT_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {status}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              备注
              <Input
                name="editLotNotes"
                className="field"
                value={editLotNotes}
                onChange={(e) => setEditLotNotes(e.target.value)}
                maxLength={500}
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存批次</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingLotId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>库存水位</h2>
        <div className="form-grid mb-3">
          <label>
            物料
            <NativeSelect name="levelItemId"
              className="w-full"
              value={levelItemId}
              onChange={(e) => setLevelItemId(e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            仓库
            <NativeSelect name="levelWarehouseId"
              className="w-full"
              value={levelWarehouseId}
              onChange={(e) => setLevelWarehouseId(e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {warehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                  {warehouse.isTransit ? ' ·在途' : ''}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {!initialLoadComplete && levels.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : levels.length === 0 ? (
          <p className="status-msg">暂无库存水位。可先收货或手工调整。</p>
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>SKU</TableHead>
                <TableHead>物料</TableHead>
                <TableHead>仓库</TableHead>
                <TableHead>库位</TableHead>
                <TableHead>批次</TableHead>
                <TableHead className="num">在手</TableHead>
                <TableHead className="num">预留</TableHead>
                <TableHead className="num">可用</TableHead>
                <TableHead>补货提示</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {levels.map((level) => {
                const item = itemMap.get(level.itemId);
                const warehouse = warehouseMap.get(level.warehouseId);
                const bin = binMap.get(level.binId);
                const belowReorder =
                  item?.reorderPoint != null &&
                  level.availableQuantity < item.reorderPoint;
                return (
                  <TableRow key={level.id} className={belowReorder ? 'text-destructive' : undefined}>
                    <TableCell className="mono">{item?.sku ?? level.itemId.slice(0, 8)}</TableCell>
                    <TableCell>{item?.name ?? '—'}</TableCell>
                    <TableCell>
                      {warehouse
                        ? `${warehouse.code} · ${warehouse.name}${warehouse.isTransit ? ' ·在途' : ''}`
                        : level.warehouseId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">
                      {bin ? bin.code : shortId(level.binId)}
                    </TableCell>
                    <TableCell className="mono">{level.lotCode || '—'}</TableCell>
                    <TableCell className="num">{level.quantity}</TableCell>
                    <TableCell className="num">{level.reservedQuantity}</TableCell>
                    <TableCell className="num">{level.availableQuantity}</TableCell>
                    <TableCell>
                      {belowReorder
                        ? `低于再订货点 ${item?.reorderPoint}`
                        : '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>补货建议</h2>
        <p className="status-msg mt-0">
          按再订货点对比可用量（默认全仓合计）；勾选后选择供应商可生成 DRAFT 采购单。
        </p>
        <div className="form-grid mb-3">
          <label>
            仓库范围
            <NativeSelect name="reorderWarehouseId"
              className="w-full"
              value={reorderWarehouseId}
              onChange={(e) => setReorderWarehouseId(e.target.value)}
            >
              <NativeSelectOption value="">全仓合计</NativeSelectOption>
              {fulfillmentWarehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            供应商
            <NativeSelect name="reorderVendorId"
              className="w-full"
              value={reorderVendorId}
              onChange={(e) => setReorderVendorId(e.target.value)}
            >
              <NativeSelectOption value="">请选择</NativeSelectOption>
              {vendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {!initialLoadComplete && reorderSuggestions.length === 0 ? (
          <TableSkeleton rows={4} />
        ) : reorderSuggestions.length === 0 ? (
          <p className="status-msg">暂无低于再订货点的物料。</p>
        ) : (
          <>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Checkbox
                      name="全选补货建议"
                      aria-label="全选补货建议"
                      checked={
                        reorderSuggestions.length > 0 &&
                        reorderSuggestions.every((row) => selectedReorderIds[row.itemId])
                      }
                      onCheckedChange={(checked) => {
                        const next: Record<string, boolean> = {};
                        if (checked === true) {
                          for (const row of reorderSuggestions) next[row.itemId] = true;
                        }
                        setSelectedReorderIds(next);
                      }}
                    />
                  </TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>物料</TableHead>
                  <TableHead className="num">可用</TableHead>
                  <TableHead className="num">在途 PO</TableHead>
                  <TableHead className="num">预计可用</TableHead>
                  <TableHead className="num">再订货点</TableHead>
                  <TableHead className="num">建议数量</TableHead>
                  <TableHead className="num">单价</TableHead>
                  <TableHead>提示</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reorderSuggestions.map((row) => (
                  <TableRow
                    key={row.itemId}
                    className={row.belowSafety ? 'text-destructive' : undefined}
                  >
                    <TableCell>
                      <Checkbox
                        name="selectedReorderIds"
                        aria-label={`选择补货建议 ${row.itemId}`}
                        checked={Boolean(selectedReorderIds[row.itemId])}
                        onCheckedChange={(checked) =>
                          setSelectedReorderIds((prev) => ({
                            ...prev,
                            [row.itemId]: checked === true,
                          }))
                        }
                      />
                    </TableCell>
                    <TableCell className="mono">{row.sku}</TableCell>
                    <TableCell>
                      {row.name}
                      <span className="status-msg"> · {row.unit}</span>
                    </TableCell>
                    <TableCell className="num">{row.availableQuantity}</TableCell>
                    <TableCell className="num">{row.openPurchaseQuantity}</TableCell>
                    <TableCell className="num">
                      {row.projectedAvailableQuantity}
                    </TableCell>
                    <TableCell className="num">{row.reorderPoint}</TableCell>
                    <TableCell className="num">
                      <Input name="reorderQtyByItem"
                        className="field num"
                        value={reorderQtyByItem[row.itemId] ?? String(row.suggestedQuantity)}
                        onChange={(e) =>
                          setReorderQtyByItem((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.value,
                          }))
                        }
                      />
                    </TableCell>
                    <TableCell className="num">
                      <Input name="reorderPriceByItem"
                        className="field num"
                        value={reorderPriceByItem[row.itemId] ?? '0'}
                        onChange={(e) =>
                          setReorderPriceByItem((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.value,
                          }))
                        }
                      />
                    </TableCell>
                    <TableCell>{row.belowSafety ? '低于安全库存' : '低于再订货点'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-actions mt-3">
              <Button
                type="button"
                disabled={busyId === 'reorder-po'}
                onClick={() => void onCreatePoFromReorder()}
              >
                {busyId === 'reorder-po' ? '生成中…' : '生成 DRAFT 采购单'}
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="panel">
        <h2>库存流水</h2>
        <p className="status-msg mt-0">按时间倒序分页；筛选在服务端执行。</p>
        <div className="form-grid mb-3">
          <label>
            物料
            <NativeSelect name="filterItemId"
              className="w-full"
              value={filterItemId}
              onChange={(e) => setMovementFilter(setFilterItemId, e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            仓库
            <NativeSelect name="filterWarehouseId"
              className="w-full"
              value={filterWarehouseId}
              onChange={(e) => setMovementFilter(setFilterWarehouseId, e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {warehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            类型
            <NativeSelect name="filterType"
              className="w-full"
              value={filterType}
              onChange={(e) =>
                setMovementFilter(setFilterType, e.target.value as MovementTypeFilter)
              }
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {MOVEMENT_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {type}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            从
            <Input name="filterFrom"
              className="field"
              type="date"
              value={filterFrom}
              onChange={(e) => setMovementFilter(setFilterFrom, e.target.value)}
            />
          </label>
          <label>
            到
            <Input name="filterTo"
              className="field"
              type="date"
              value={filterTo}
              onChange={(e) => setMovementFilter(setFilterTo, e.target.value)}
            />
          </label>
        </div>
        {!initialLoadComplete && movementsLoading && movements.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : movements.length === 0 ? (
          <p className="status-msg">暂无流水（或筛选无结果）。</p>
        ) : (
          <Table className={movementsLoading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>时间</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>物料</TableHead>
                <TableHead>仓库</TableHead>
                <TableHead className="num">数量</TableHead>
                <TableHead>参考</TableHead>
                <TableHead>原因</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((row) => {
                const item = itemMap.get(row.itemId);
                const warehouse = warehouseMap.get(row.warehouseId);
                const refLabel = row.referenceType
                  ? `${row.referenceType}:${shortId(row.referenceId)}`
                  : '—';
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">
                      {new Date(row.occurredAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="mono">{row.type}</TableCell>
                    <TableCell>
                      {item ? (
                        <>
                          <span className="mono">{item.sku}</span> · {item.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.itemId)}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {warehouse ? (
                        <>
                          <span className="mono">{warehouse.code}</span> · {warehouse.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.warehouseId)}</span>
                      )}
                    </TableCell>
                    <TableCell className="num">{row.quantity}</TableCell>
                    <TableCell className="mono">{refLabel}</TableCell>
                    <TableCell>{row.reason?.trim() ? row.reason : '—'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {movementMeta ? (
          <div className="form-actions mt-3 items-center">
            <span className="status-msg">
              第 {movementMeta.page}/{movementMeta.totalPages} 页 · 共 {movementMeta.total} 条
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage <= 1 || movementsLoading}
              onClick={() => setMovementPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage >= movementMeta.totalPages || movementsLoading}
              onClick={() => setMovementPage((p) => p + 1)}
            >
              下一页
            </Button>
          </div>
        ) : null}
      </div>

      <div className="panel">
        <h2>盘点</h2>
        <p className="status-msg mt-0">
          按仓建单并录入实盘；提交后过账生成 ADJUSTMENT（不改预留）。负差异不得低于预留量。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateStocktake}>
          <label>
            仓库
            <NativeSelect name="stkWarehouseId"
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
            物料
            <NativeSelect name="stkItemId"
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
            实盘数量（可空）
            <Input name="stkCounted"
              className="field"
              value={stkCounted}
              onChange={(e) => setStkCounted(e.target.value)}
              placeholder="创建后可再填"
            />
          </label>
          <label>
            原因
            <Input name="stkReason"
              className="field"
              value={stkReason}
              onChange={(e) => setStkReason(e.target.value)}
              maxLength={200}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-stk'}>
              新建盘点单
            </Button>
          </div>
        </form>
        {stocktakes.length === 0 ? (
          <p className="status-msg">暂无盘点单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>仓库</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>行摘要</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stocktakes.map((doc) => {
                const warehouse = warehouseMap.get(doc.warehouseId);
                const summary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    const counted =
                      line.countedQuantity == null ? '—' : String(line.countedQuantity);
                    return `${item?.sku ?? 'item'} 系统${line.systemQuantity}/实盘${counted}(Δ${line.variance})`;
                  })
                  .join(', ');
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{warehouse ? warehouse.code : shortId(doc.warehouseId)}</TableCell>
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
                              录实盘
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'refresh')}
                            >
                              刷新系统数
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'submit')}
                            >
                              提交
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'COUNTED' ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runStocktakeAction(doc, 'post')}
                          >
                            过账
                          </Button>
                        ) : null}
                        {doc.status === 'DRAFT' || doc.status === 'COUNTED' ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runStocktakeAction(doc, 'cancel')}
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
        {editingStocktakeId ? (
          <form className="form-grid mt-4" onSubmit={onSaveStocktakeCounts}>
            <p className="status-msg m-0">编辑实盘数量（草稿）</p>
            {(stocktakes.find((row) => row.id === editingStocktakeId)?.lines ?? []).map(
              (line) => {
                const item = itemMap.get(line.itemId);
                return (
                  <label key={line.id}>
                    {item?.sku ?? shortId(line.itemId)}（系统 {line.systemQuantity}）
                    <Input name="editCounted"
                      className="field"
                      value={editCounted[line.id] ?? ''}
                      onChange={(e) =>
                        setEditCounted((prev) => ({ ...prev, [line.id]: e.target.value }))
                      }
                    />
                  </label>
                );
              },
            )}
            <div className="form-actions">
              <Button type="submit" disabled={busyId === editingStocktakeId}>
                保存实盘
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setEditingStocktakeId(null)}
              >
                关闭
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2>手工调整</h2>
        <form className="form-grid" onSubmit={onAdjust}>
          <label>
            物料
            <NativeSelect name="adjustItemId"
              className="w-full"
              value={adjustItemId}
              onChange={(e) => setAdjustItemId(e.target.value)}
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
            仓库
            <NativeSelect name="adjustWarehouseId"
              className="w-full"
              value={adjustWarehouseId}
              onChange={(e) => {
                setAdjustWarehouseId(e.target.value);
                setAdjustBinId('');
              }}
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
            库位
            <NativeSelect name="adjustBinId"
              className="w-full"
              value={adjustBinId}
              onChange={(e) => setAdjustBinId(e.target.value)}
            >
              <NativeSelectOption value="">DEFAULT（自动）</NativeSelectOption>
              {adjustBins.map((bin) => (
                <NativeSelectOption key={bin.id} value={bin.id}>
                  {bin.code}
                  {bin.isDefault ? ' · 默认' : ''} · {bin.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            批次
            <Input
              name="adjustLotCode"
              className="field"
              list="adjust-lot-suggestions"
              value={adjustLotCode}
              onChange={(e) => setAdjustLotCode(e.target.value)}
              placeholder="空=无批次；可选手输新码"
              maxLength={64}
            />
            <datalist id="adjust-lot-suggestions">
              {adjustLotSuggestions.map((lot) => (
                <option key={lot.id} value={lot.code}>
                  {lot.status}
                  {lot.expiryDate ? ` · ${lot.expiryDate}` : ''}
                </option>
              ))}
            </datalist>
          </label>
          <label>
            数量（有符号）
            <Input name="adjustQty"
              className="field"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <Input name="adjustReason"
              className="field"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
              maxLength={200}
              placeholder="如：盘点差异"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">调整</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>调拨单</h2>
        <p className="lede">
          DRAFT → 发出（源仓出库进入在途仓）→ 部分/全部接收（在途出库入目标仓 DEFAULT）。发出后不可取消。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateTransferOrder}>
          <label>
            源仓
            <NativeSelect name="fromWarehouseId"
              className="w-full"
              value={fromWarehouseId}
              onChange={(e) => setFromWarehouseId(e.target.value)}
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
            目标仓
            <NativeSelect name="toWarehouseId"
              className="w-full"
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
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
            物料
            <NativeSelect name="transferItemId"
              className="w-full"
              value={transferItemId}
              onChange={(e) => setTransferItemId(e.target.value)}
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
            <Input name="transferQty"
              className="field"
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因（可选）
            <Input name="transferReason"
              className="field"
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              maxLength={200}
              placeholder="如：补仓"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-trf'}>
              创建草稿
            </Button>
            <Button type="button" variant="secondary" onClick={() => void refresh()}>
              刷新
            </Button>
          </div>
        </form>

        {transferOrders.length === 0 ? (
          <p className="status-msg">暂无调拨单</p>
        ) : (
          <Table className="data-table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>源仓 → 目标仓</TableHead>
                <TableHead>行</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transferOrders.map((doc) => {
                const fromWh = warehouseMap.get(doc.fromWarehouseId);
                const toWh = warehouseMap.get(doc.toWarehouseId);
                const canReceive =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_RECEIVED';
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>
                      <span className="mono">{fromWh?.code ?? shortId(doc.fromWarehouseId)}</span>
                      {' → '}
                      <span className="mono">{toWh?.code ?? shortId(doc.toWarehouseId)}</span>
                    </TableCell>
                    <TableCell>
                      {doc.lines.map((line) => {
                        const item = itemMap.get(line.itemId);
                        const remaining =
                          Number(line.shippedQuantity) - Number(line.receivedQuantity);
                        return (
                          <div key={line.id} className="mb-1">
                            <span className="mono">{item?.sku ?? shortId(line.itemId)}</span>
                            {' · '}
                            订 {line.quantity} / 发 {line.shippedQuantity} / 收{' '}
                            {line.receivedQuantity}
                            {canReceive && remaining > 1e-9 ? (
                              <label className="ml-2 inline-flex items-center gap-1 text-sm">
                                本次收
                                <Input name="receiveQtyByLine"
                                  className="field"
                                  style={{ width: '4.5rem' }}
                                  value={
                                    receiveQtyByLine[line.id] ?? String(remaining)
                                  }
                                  onChange={(e) =>
                                    setReceiveQtyByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                            ) : null}
                          </div>
                        );
                      })}
                      {doc.reason ? (
                        <div className="status-msg mt-1">{doc.reason}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions flex-wrap">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              type="button"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'submit')}
                            >
                              提交审批
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'cancel')}
                            >
                              取消
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'delete')}
                            >
                              删除
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'PENDING_APPROVAL' ? (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'receive')}
                          >
                            接收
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
        <h2>即时调拨</h2>
        <p className="lede">
          一次完成发出+接收（封装正式调拨单）；事务内经在途后入目标仓，适合快捷操作。
        </p>
        <form className="form-grid" onSubmit={onInstantTransfer}>
          <label>
            物料
            <NativeSelect name="instantItemId"
              className="w-full"
              value={instantItemId}
              onChange={(e) => setInstantItemId(e.target.value)}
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
            源仓
            <NativeSelect name="instantFromId"
              className="w-full"
              value={instantFromId}
              onChange={(e) => setInstantFromId(e.target.value)}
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
            目标仓
            <NativeSelect name="instantToId"
              className="w-full"
              value={instantToId}
              onChange={(e) => setInstantToId(e.target.value)}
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
            数量
            <Input name="instantQty"
              className="field"
              value={instantQty}
              onChange={(e) => setInstantQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">即时调拨</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
