'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { InlineLoading } from '../../components/page-loading';
import type {
  ItemDto,
  ListStockMovementsQuery,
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
import {
  ApiError,
  inventoryApi,
  purchaseApi,
  stocktakeApi,
  stockTransferOrderApi,
} from '../../lib/api';
import { StatusBadge } from '../../components/status-badge';

const MOVEMENT_TYPES = ['INBOUND', 'OUTBOUND', 'ADJUSTMENT', 'TRANSFER'] as const;
type MovementTypeFilter = (typeof MOVEMENT_TYPES)[number] | '';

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

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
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
    }
  }, [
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
    }
  }, [levelItemId, levelWarehouseId]);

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
    }
  }, [reorderWarehouseId]);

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
      if (!reorderVendorId && nextVendors[0]) setReorderVendorId(nextVendors[0].id);
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      if (!adjustItemId && firstActive) setAdjustItemId(firstActive.id);
      if (!transferItemId && firstActive) setTransferItemId(firstActive.id);
      if (!instantItemId && firstActive) setInstantItemId(firstActive.id);
      if (!adjustWarehouseId && nextWarehouses[0]) setAdjustWarehouseId(nextWarehouses[0].id);
      if (!stkWarehouseId && nextWarehouses[0]) setStkWarehouseId(nextWarehouses[0].id);
      if (!stkItemId && firstActive) setStkItemId(firstActive.id);
      if (!fromWarehouseId && nextWarehouses[0]) setFromWarehouseId(nextWarehouses[0].id);
      if (!toWarehouseId && nextWarehouses[1]) setToWarehouseId(nextWarehouses[1].id);
      else if (!toWarehouseId && nextWarehouses[0]) setToWarehouseId(nextWarehouses[0].id);
      if (!instantFromId && nextWarehouses[0]) setInstantFromId(nextWarehouses[0].id);
      if (!instantToId && nextWarehouses[1]) setInstantToId(nextWarehouses[1].id);
      else if (!instantToId && nextWarehouses[0]) setInstantToId(nextWarehouses[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    adjustItemId,
    adjustWarehouseId,
    fromWarehouseId,
    instantFromId,
    instantItemId,
    instantToId,
    reorderVendorId,
    showDeletedItems,
    showDeletedWarehouses,
    stkItemId,
    stkWarehouseId,
    toWarehouseId,
    transferItemId,
  ]);

  const loadStocktakes = useCallback(async () => {
    try {
      const paged = await stocktakeApi.list({ page: 1, pageSize: 20 });
      setStocktakes(paged.items);
    } catch (err) {
      setError(errMessage(err));
    }
  }, []);

  const loadTransferOrders = useCallback(async () => {
    try {
      const paged = await stockTransferOrderApi.list({ page: 1, pageSize: 20 });
      setTransferOrders(paged.items);
    } catch (err) {
      setError(errMessage(err));
    }
  }, []);

  const refresh = useCallback(async () => {
    await refreshMasters();
    await loadLevels();
    await loadReorderSuggestions();
    await loadMovements();
    await loadStocktakes();
    await loadTransferOrders();
  }, [
    loadLevels,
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
    if (!binWarehouseId && warehouses[0]) setBinWarehouseId(warehouses[0].id);
  }, [warehouses, binWarehouseId]);

  useEffect(() => {
    if (binWarehouseId) void loadBins(binWarehouseId);
  }, [binWarehouseId, loadBins]);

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
    action: 'issue' | 'receive' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setMessage(null);
    setError(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(`确认删除草稿 ${doc.number}？`)) return;
        await stockTransferOrderApi.delete(doc.id);
        setMessage(`${doc.number} 已删除`);
      } else if (action === 'issue') {
        await stockTransferOrderApi.issue(doc.id);
        setMessage(`${doc.number} 已发出`);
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

  return (
    <div className="page">
      <h1>库存</h1>
      <p>主数据维护、水位查看、补货建议、盘点单、手工调整与仓间调拨单。</p>
      <StatusBanner error={error} message={message} />

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">物料</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedItems}
              onChange={(e) => setShowDeletedItems(e.target.checked)}
            />
            显示已删除
          </label>
        </div>
        {loading ? (
          <InlineLoading />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>名称</th>
                <th>单位</th>
                <th>分类</th>
                <th className="num">安全库存</th>
                <th className="num">再订货点</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="mono">{item.sku}</td>
                  <td>{item.name}</td>
                  <td>{item.unit}</td>
                  <td>{item.category ?? '—'}</td>
                  <td className="num">{item.safetyStock ?? '—'}</td>
                  <td className="num">{item.reorderPoint ?? '—'}</td>
                  <td>{item.isActive ? '启用' : '停用'}</td>
                  <td className="flex flex-wrap gap-2">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!showDeletedItems ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateItem}>
          <label>
            SKU
            <input className="field" value={sku} onChange={(e) => setSku(e.target.value)} required />
          </label>
          <label>
            名称
            <input
              className="field"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
            />
          </label>
          <label>
            单位
            <input className="field" value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </label>
          <label>
            分类
            <input
              className="field"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            安全库存
            <input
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
            <input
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
              <input
                className="field"
                value={editSku}
                onChange={(e) => setEditSku(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </label>
            <label>
              单位
              <input
                className="field"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                required
              />
            </label>
            <label>
              分类
              <input
                className="field"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label>
              安全库存
              <input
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
              <input
                className="field"
                type="number"
                min="0"
                step="any"
                value={editReorderPoint}
                onChange={(e) => setEditReorderPoint(e.target.value)}
                placeholder="可选"
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              启用
            </label>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">仓库</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedWarehouses}
              onChange={(e) => setShowDeletedWarehouses(e.target.checked)}
            />
            显示已删除
          </label>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>编码</th>
              <th>名称</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {warehouses.map((warehouse) => (
              <tr key={warehouse.id}>
                <td className="mono">{warehouse.code}</td>
                <td>{warehouse.name}</td>
                <td className="flex flex-wrap gap-2">
                  {showDeletedWarehouses ? (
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showDeletedWarehouses ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateWarehouse}>
          <label>
            编码
            <input
              className="field"
              value={whCode}
              onChange={(e) => setWhCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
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
              <input
                className="field"
                value={editWhCode}
                onChange={(e) => setEditWhCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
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
        <h2 className="mb-3 text-base">库位</h2>
        <p className="status-msg mt-0">
          建仓自动生成 DEFAULT 库位；水位按库位+批次切片。不可删除默认库位。
        </p>
        <div className="form-grid mb-3">
          <label>
            仓库
            <select
              className="field"
              value={binWarehouseId}
              onChange={(e) => setBinWarehouseId(e.target.value)}
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(binsByWarehouse[binWarehouseId] ?? []).length === 0 ? (
          <p className="status-msg">暂无库位</p>
        ) : (
          <table className="table mb-3">
            <thead>
              <tr>
                <th>编码</th>
                <th>名称</th>
                <th>默认</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {(binsByWarehouse[binWarehouseId] ?? []).map((bin) => (
                <tr key={bin.id}>
                  <td className="mono">{bin.code}</td>
                  <td>{bin.name}</td>
                  <td>{bin.isDefault ? '是' : '—'}</td>
                  <td>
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <form className="form-grid" onSubmit={onCreateBin}>
          <label>
            编码
            <input
              className="field"
              value={binCode}
              onChange={(e) => setBinCode(e.target.value)}
              required
              maxLength={64}
            />
          </label>
          <label>
            名称
            <input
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
        <h2 className="mb-3 text-base">库存水位</h2>
        <div className="form-grid mb-3">
          <label>
            物料
            <select
              className="field"
              value={levelItemId}
              onChange={(e) => setLevelItemId(e.target.value)}
            >
              <option value="">全部</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            仓库
            <select
              className="field"
              value={levelWarehouseId}
              onChange={(e) => setLevelWarehouseId(e.target.value)}
            >
              <option value="">全部</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : levels.length === 0 ? (
          <p className="status-msg">暂无库存水位。可先收货或手工调整。</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>物料</th>
                <th>仓库</th>
                <th>库位</th>
                <th>批次</th>
                <th className="num">在手</th>
                <th className="num">预留</th>
                <th className="num">可用</th>
                <th>补货提示</th>
              </tr>
            </thead>
            <tbody>
              {levels.map((level) => {
                const item = itemMap.get(level.itemId);
                const warehouse = warehouseMap.get(level.warehouseId);
                const bin = binMap.get(level.binId);
                const belowReorder =
                  item?.reorderPoint != null &&
                  level.availableQuantity < item.reorderPoint;
                return (
                  <tr key={level.id} className={belowReorder ? 'text-destructive' : undefined}>
                    <td className="mono">{item?.sku ?? level.itemId.slice(0, 8)}</td>
                    <td>{item?.name ?? '—'}</td>
                    <td>
                      {warehouse
                        ? `${warehouse.code} · ${warehouse.name}`
                        : level.warehouseId.slice(0, 8)}
                    </td>
                    <td className="mono">
                      {bin ? bin.code : shortId(level.binId)}
                    </td>
                    <td className="mono">{level.lotCode || '—'}</td>
                    <td className="num">{level.quantity}</td>
                    <td className="num">{level.reservedQuantity}</td>
                    <td className="num">{level.availableQuantity}</td>
                    <td>
                      {belowReorder
                        ? `低于再订货点 ${item?.reorderPoint}`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">补货建议</h2>
        <p className="status-msg mt-0">
          按再订货点对比可用量（默认全仓合计）；勾选后选择供应商可生成 DRAFT 采购单。
        </p>
        <div className="form-grid mb-3">
          <label>
            仓库范围
            <select
              className="field"
              value={reorderWarehouseId}
              onChange={(e) => setReorderWarehouseId(e.target.value)}
            >
              <option value="">全仓合计</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            供应商
            <select
              className="field"
              value={reorderVendorId}
              onChange={(e) => setReorderVendorId(e.target.value)}
            >
              <option value="">请选择</option>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : reorderSuggestions.length === 0 ? (
          <p className="status-msg">暂无低于再订货点的物料。</p>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="全选补货建议"
                      checked={
                        reorderSuggestions.length > 0 &&
                        reorderSuggestions.every((row) => selectedReorderIds[row.itemId])
                      }
                      onChange={(e) => {
                        const next: Record<string, boolean> = {};
                        if (e.target.checked) {
                          for (const row of reorderSuggestions) next[row.itemId] = true;
                        }
                        setSelectedReorderIds(next);
                      }}
                    />
                  </th>
                  <th>SKU</th>
                  <th>物料</th>
                  <th className="num">可用</th>
                  <th className="num">再订货点</th>
                  <th className="num">建议数量</th>
                  <th className="num">单价</th>
                  <th>提示</th>
                </tr>
              </thead>
              <tbody>
                {reorderSuggestions.map((row) => (
                  <tr
                    key={row.itemId}
                    className={row.belowSafety ? 'text-destructive' : undefined}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={Boolean(selectedReorderIds[row.itemId])}
                        onChange={(e) =>
                          setSelectedReorderIds((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.checked,
                          }))
                        }
                      />
                    </td>
                    <td className="mono">{row.sku}</td>
                    <td>
                      {row.name}
                      <span className="status-msg"> · {row.unit}</span>
                    </td>
                    <td className="num">{row.availableQuantity}</td>
                    <td className="num">{row.reorderPoint}</td>
                    <td className="num">
                      <input
                        className="field num"
                        value={reorderQtyByItem[row.itemId] ?? String(row.suggestedQuantity)}
                        onChange={(e) =>
                          setReorderQtyByItem((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.value,
                          }))
                        }
                      />
                    </td>
                    <td className="num">
                      <input
                        className="field num"
                        value={reorderPriceByItem[row.itemId] ?? '0'}
                        onChange={(e) =>
                          setReorderPriceByItem((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.value,
                          }))
                        }
                      />
                    </td>
                    <td>{row.belowSafety ? '低于安全库存' : '低于再订货点'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
        <h2 className="mb-3 text-base">库存流水</h2>
        <p className="status-msg mt-0">按时间倒序分页；筛选在服务端执行。</p>
        <div className="form-grid mb-3">
          <label>
            物料
            <select
              className="field"
              value={filterItemId}
              onChange={(e) => setMovementFilter(setFilterItemId, e.target.value)}
            >
              <option value="">全部</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            仓库
            <select
              className="field"
              value={filterWarehouseId}
              onChange={(e) => setMovementFilter(setFilterWarehouseId, e.target.value)}
            >
              <option value="">全部</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            类型
            <select
              className="field"
              value={filterType}
              onChange={(e) =>
                setMovementFilter(setFilterType, e.target.value as MovementTypeFilter)
              }
            >
              <option value="">全部</option>
              {MOVEMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label>
            从
            <input
              className="field"
              type="date"
              value={filterFrom}
              onChange={(e) => setMovementFilter(setFilterFrom, e.target.value)}
            />
          </label>
          <label>
            到
            <input
              className="field"
              type="date"
              value={filterTo}
              onChange={(e) => setMovementFilter(setFilterTo, e.target.value)}
            />
          </label>
        </div>
        {movementsLoading ? (
          <p className="status-msg">加载中…</p>
        ) : movements.length === 0 ? (
          <p className="status-msg">暂无流水（或筛选无结果）。</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>时间</th>
                <th>类型</th>
                <th>物料</th>
                <th>仓库</th>
                <th className="num">数量</th>
                <th>参考</th>
                <th>原因</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((row) => {
                const item = itemMap.get(row.itemId);
                const warehouse = warehouseMap.get(row.warehouseId);
                const refLabel = row.referenceType
                  ? `${row.referenceType}:${shortId(row.referenceId)}`
                  : '—';
                return (
                  <tr key={row.id}>
                    <td className="mono">
                      {new Date(row.occurredAt).toLocaleString()}
                    </td>
                    <td className="mono">{row.type}</td>
                    <td>
                      {item ? (
                        <>
                          <span className="mono">{item.sku}</span> · {item.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.itemId)}</span>
                      )}
                    </td>
                    <td>
                      {warehouse ? (
                        <>
                          <span className="mono">{warehouse.code}</span> · {warehouse.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.warehouseId)}</span>
                      )}
                    </td>
                    <td className="num">{row.quantity}</td>
                    <td className="mono">{refLabel}</td>
                    <td>{row.reason?.trim() ? row.reason : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
        <h2 className="mb-3 text-base">盘点</h2>
        <p className="status-msg mt-0">
          按仓建单并录入实盘；提交后过账生成 ADJUSTMENT（不改预留）。负差异不得低于预留量。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateStocktake}>
          <label>
            仓库
            <select
              className="field"
              value={stkWarehouseId}
              onChange={(e) => setStkWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            物料
            <select
              className="field"
              value={stkItemId}
              onChange={(e) => setStkItemId(e.target.value)}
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
            实盘数量（可空）
            <input
              className="field"
              value={stkCounted}
              onChange={(e) => setStkCounted(e.target.value)}
              placeholder="创建后可再填"
            />
          </label>
          <label>
            原因
            <input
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
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>仓库</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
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
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>{warehouse ? warehouse.code : shortId(doc.warehouseId)}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{summary || '—'}</td>
                    <td>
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                    <input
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
        <h2 className="mb-3 text-base">手工调整</h2>
        <form className="form-grid" onSubmit={onAdjust}>
          <label>
            物料
            <select
              className="field"
              value={adjustItemId}
              onChange={(e) => setAdjustItemId(e.target.value)}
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
            仓库
            <select
              className="field"
              value={adjustWarehouseId}
              onChange={(e) => {
                setAdjustWarehouseId(e.target.value);
                setAdjustBinId('');
              }}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            库位
            <select
              className="field"
              value={adjustBinId}
              onChange={(e) => setAdjustBinId(e.target.value)}
            >
              <option value="">DEFAULT（自动）</option>
              {adjustBins.map((bin) => (
                <option key={bin.id} value={bin.id}>
                  {bin.code}
                  {bin.isDefault ? ' · 默认' : ''} · {bin.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            批次
            <input
              className="field"
              value={adjustLotCode}
              onChange={(e) => setAdjustLotCode(e.target.value)}
              placeholder="空=无批次"
              maxLength={64}
            />
          </label>
          <label>
            数量（有符号）
            <input
              className="field"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <input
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
        <h2 className="mb-3 text-base">调拨单</h2>
        <p className="status-msg mt-0">
          DRAFT → 发出（源仓出库）→ 部分/全部接收（目标仓入库）。发出后不可取消；无在途仓。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateTransferOrder}>
          <label>
            源仓
            <select
              className="field"
              value={fromWarehouseId}
              onChange={(e) => setFromWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            目标仓
            <select
              className="field"
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            物料
            <select
              className="field"
              value={transferItemId}
              onChange={(e) => setTransferItemId(e.target.value)}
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
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因（可选）
            <input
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
          <table className="data-table">
            <thead>
              <tr>
                <th>单号</th>
                <th>状态</th>
                <th>源仓 → 目标仓</th>
                <th>行</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {transferOrders.map((doc) => {
                const fromWh = warehouseMap.get(doc.fromWarehouseId);
                const toWh = warehouseMap.get(doc.toWarehouseId);
                const canReceive =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_RECEIVED';
                return (
                  <tr key={doc.id}>
                    <td className="mono">{doc.number}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>
                      <span className="mono">{fromWh?.code ?? shortId(doc.fromWarehouseId)}</span>
                      {' → '}
                      <span className="mono">{toWh?.code ?? shortId(doc.toWarehouseId)}</span>
                    </td>
                    <td>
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
                                <input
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
                    </td>
                    <td>
                      <div className="form-actions flex-wrap">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              type="button"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'issue')}
                            >
                              发出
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">即时调拨</h2>
        <p className="status-msg mt-0">
          一次完成发出+接收（内部走正式调拨单封装），适合无在途场景的快捷操作。
        </p>
        <form className="form-grid" onSubmit={onInstantTransfer}>
          <label>
            物料
            <select
              className="field"
              value={instantItemId}
              onChange={(e) => setInstantItemId(e.target.value)}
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
            源仓
            <select
              className="field"
              value={instantFromId}
              onChange={(e) => setInstantFromId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            目标仓
            <select
              className="field"
              value={instantToId}
              onChange={(e) => setInstantToId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量
            <input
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
