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
import { PageHeaderHeading } from '../../components/console-icons';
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
  inventoryApi,
  purchaseApi,
  stocktakeApi,
  stockTransferOrderApi,
} from '../../lib/api';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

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
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [itemPage, setItemPage] = useState(1);
  const [itemMeta, setItemMeta] = useState<PageMeta | null>(null);
  const [liveItems, setLiveItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [warehousePage, setWarehousePage] = useState(1);
  const [warehouseMeta, setWarehouseMeta] = useState<PageMeta | null>(null);
  const [liveWarehouses, setLiveWarehouses] = useState<WarehouseDto[]>([]);
  const [levels, setLevels] = useState<StockLevelDto[]>([]);
  const [levelPage, setLevelPage] = useState(1);
  const [levelMeta, setLevelMeta] = useState<PageMeta | null>(null);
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
  const [reorderPage, setReorderPage] = useState(1);
  const [reorderMeta, setReorderMeta] = useState<PageMeta | null>(null);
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
  const [lotPage, setLotPage] = useState(1);
  const [lotMeta, setLotMeta] = useState<PageMeta | null>(null);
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
  const [transferOrdersPage, setTransferOrdersPage] = useState(1);
  const [transferOrdersMeta, setTransferOrdersMeta] = useState<PageMeta | null>(null);
  const [receiveQtyByLine, setReceiveQtyByLine] = useState<Record<string, string>>({});
  const [instantItemId, setInstantItemId] = useState('');
  const [instantFromId, setInstantFromId] = useState('');
  const [instantToId, setInstantToId] = useState('');
  const [instantQty, setInstantQty] = useState('1');

  const [stocktakes, setStocktakes] = useState<StocktakeDto[]>([]);
  const [stocktakesPage, setStocktakesPage] = useState(1);
  const [stocktakesMeta, setStocktakesMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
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

  const activeItems = useMemo(
    () => liveItems.filter((item) => item.isActive),
    [liveItems],
  );
  const fulfillmentWarehouses = useMemo(
    () => liveWarehouses.filter((warehouse) => !warehouse.isTransit),
    [liveWarehouses],
  );
  const itemMap = useMemo(
    () => new Map(liveItems.map((item) => [item.id, item])),
    [liveItems],
  );
  const warehouseMap = useMemo(
    () => new Map(liveWarehouses.map((warehouse) => [warehouse.id, warehouse])),
    [liveWarehouses],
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
      setError(formatPanelError(err, t));
    }
  }, [t]);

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
      setError(formatPanelError(err, t));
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
    t,
  ]);

  const loadLevels = useCallback(
    async (page = 1) => {
      setPageBusy('levels');
      try {
        const paged = await inventoryApi.listStockLevels({
          page,
          pageSize: 20,
          itemId: levelItemId || undefined,
          warehouseId: levelWarehouseId || undefined,
        });
        setLevels(paged.items);
        setLevelPage(page);
        setLevelMeta(paged.meta);
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(null);
        completeInitialLoad('levels');
      }
    },
    [completeInitialLoad, levelItemId, levelWarehouseId, t],
  );

  const loadReorderSuggestions = useCallback(
    async (page = 1) => {
      setPageBusy('reorder');
      try {
        const paged = await inventoryApi.listReorderSuggestions({
          page,
          pageSize: 20,
          warehouseId: reorderWarehouseId || undefined,
        });
        setReorderSuggestions(paged.items);
        setReorderPage(page);
        setReorderMeta(paged.meta);
        setSelectedReorderIds((prev) => {
          const keep: Record<string, boolean> = {};
          for (const row of paged.items) {
            if (prev[row.itemId]) keep[row.itemId] = true;
          }
          return keep;
        });
        setReorderQtyByItem((prev) => {
          const nextMap: Record<string, string> = {};
          for (const row of paged.items) {
            nextMap[row.itemId] =
              prev[row.itemId] ?? String(row.suggestedQuantity);
          }
          return nextMap;
        });
        setReorderPriceByItem((prev) => {
          const nextMap: Record<string, string> = {};
          for (const row of paged.items) {
            nextMap[row.itemId] = prev[row.itemId] ?? '0';
          }
          return nextMap;
        });
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(null);
        completeInitialLoad('reorder');
      }
    },
    [completeInitialLoad, reorderWarehouseId, t],
  );

  const refreshMasters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        pagedItems,
        liveItemPage,
        pagedWarehouses,
        liveWarehousePage,
        nextVendors,
      ] = await Promise.all([
        inventoryApi.listItems({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedItems || undefined,
        }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }),
        inventoryApi.listWarehouses({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedWarehouses || undefined,
        }),
        inventoryApi.listWarehouses({ page: 1, pageSize: 100 }),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
      ]);
      setItems(pagedItems.items);
      setItemPage(1);
      setItemMeta(pagedItems.meta);
      setLiveItems(liveItemPage.items);
      setWarehouses(pagedWarehouses.items);
      setWarehousePage(1);
      setWarehouseMeta(pagedWarehouses.meta);
      setLiveWarehouses(liveWarehousePage.items);
      setVendors(nextVendors);
      setReorderVendorId((value) => value || nextVendors[0]?.id || '');
      const firstActive =
        liveItemPage.items.find((item) => item.isActive) ?? liveItemPage.items[0];
      setAdjustItemId((value) => value || firstActive?.id || '');
      setTransferItemId((value) => value || firstActive?.id || '');
      setInstantItemId((value) => value || firstActive?.id || '');
      setLotItemId((value) => value || firstActive?.id || '');
      const operable = liveWarehousePage.items.filter(
        (warehouse) => !warehouse.isTransit,
      );
      setAdjustWarehouseId((value) => value || operable[0]?.id || '');
      setStkWarehouseId((value) => value || operable[0]?.id || '');
      setStkItemId((value) => value || firstActive?.id || '');
      setBinWarehouseId((value) => value || operable[0]?.id || '');
      setFromWarehouseId((value) => value || operable[0]?.id || '');
      setToWarehouseId((value) => value || operable[1]?.id || operable[0]?.id || '');
      setInstantFromId((value) => value || operable[0]?.id || '');
      setInstantToId((value) => value || operable[1]?.id || operable[0]?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      completeInitialLoad('masters');
    }
  }, [
    completeInitialLoad,
    showDeletedItems,
    showDeletedWarehouses,
    t,
  ]);

  async function loadItemsPage(page: number) {
    setPageBusy('items');
    setError(null);
    try {
      const paged = await inventoryApi.listItems({
        page,
        pageSize: 20,
        deletedOnly: showDeletedItems || undefined,
      });
      setItems(paged.items);
      setItemPage(page);
      setItemMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadWarehousesPage(page: number) {
    setPageBusy('warehouses');
    setError(null);
    try {
      const paged = await inventoryApi.listWarehouses({
        page,
        pageSize: 20,
        deletedOnly: showDeletedWarehouses || undefined,
      });
      setWarehouses(paged.items);
      setWarehousePage(page);
      setWarehouseMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  const loadStocktakes = useCallback(async (page = 1) => {
    setPageBusy('stocktakes');
    try {
      const paged = await stocktakeApi.list({ page, pageSize: 20 });
      setStocktakes(paged.items);
      setStocktakesPage(page);
      setStocktakesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
      completeInitialLoad('stocktakes');
    }
  }, [completeInitialLoad, t]);

  const loadTransferOrders = useCallback(async (page = 1) => {
    setPageBusy('transfers');
    try {
      const paged = await stockTransferOrderApi.list({ page, pageSize: 20 });
      setTransferOrders(paged.items);
      setTransferOrdersPage(page);
      setTransferOrdersMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
      completeInitialLoad('transfers');
    }
  }, [completeInitialLoad, t]);

  const loadLots = useCallback(
    async (page = 1) => {
      setPageBusy('lots');
      try {
        const paged = await inventoryApi.listLots({
          page,
          pageSize: 20,
          itemId: lotFilterItemId || undefined,
          deletedOnly: showDeletedLots || undefined,
        });
        setLots(paged.items);
        setLotPage(page);
        setLotMeta(paged.meta);
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(null);
        completeInitialLoad('lots');
      }
    },
    [completeInitialLoad, lotFilterItemId, showDeletedLots, t],
  );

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
      setError(t('inventory.reorder.vendorRequired'));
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
      setError(t('inventory.reorder.selectAtLeastOne'));
      return;
    }
    if (lines.some((line) => !(line.quantity > 0) || Number.isNaN(line.unitPrice) || line.unitPrice < 0)) {
      setError(t('inventory.reorder.qtyPriceInvalid'));
      return;
    }
    setBusyId('reorder-po');
    try {
      const order = await purchaseApi.createOrder({
        vendorId: reorderVendorId,
        lines,
      });
      setSelectedReorderIds({});
      setMessage(t('inventory.reorder.poCreated', { number: order.number }));
      await loadReorderSuggestions();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('inventory.items.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('inventory.items.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('inventory.warehouses.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('inventory.warehouses.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }


  async function onRestoreItem(item: ItemDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreItem(item.id);
      setMessage(t('inventory.items.restored'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onRestoreWarehouse(warehouse: WarehouseDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreWarehouse(warehouse.id);
      setMessage(t('inventory.warehouses.restored'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteItem(item: ItemDto) {
    if (!window.confirm(t('inventory.items.confirmDelete', { sku: item.sku }))) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteItem(item.id);
      if (editingItemId === item.id) setEditingItemId(null);
      setMessage(t('inventory.items.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteWarehouse(warehouse: WarehouseDto) {
    if (!window.confirm(t('inventory.warehouses.confirmDelete', { code: warehouse.code }))) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteWarehouse(warehouse.id);
      if (editingWhId === warehouse.id) setEditingWhId(null);
      setMessage(t('inventory.warehouses.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onCreateStocktake(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!stkWarehouseId || !stkItemId) {
      setError(t('inventory.stocktake.selectWhItem'));
      return;
    }
    const counted =
      stkCounted.trim() === '' ? undefined : Number(stkCounted);
    if (
      counted !== undefined &&
      (!Number.isFinite(counted) || counted < 0)
    ) {
      setError(t('inventory.stocktake.countedInvalid'));
      return;
    }
    setBusyId('create-stk');
    try {
      const created = await stocktakeApi.create({
        warehouseId: stkWarehouseId,
        reason: stkReason.trim() || undefined,
        lines: [{ itemId: stkItemId, countedQuantity: counted }],
      });
      setMessage(t('inventory.stocktake.created', { number: created.number }));
      setStkCounted('');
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
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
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
          throw new Error(t('inventory.stocktake.countedInvalid'));
        }
        return {
          itemId: line.itemId,
          binId: line.binId,
          lotCode: line.lotCode,
          countedQuantity,
        };
      });
      await stocktakeApi.update(doc.id, { lines });
      setEditingStocktakeId(null);
      setMessage(t('inventory.stocktake.countsSaved', { number: doc.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setError(t('inventory.adjust.qtyInvalid'));
      return;
    }
    const reason = adjustReason.trim();
    if (!reason) {
      setError(t('inventory.adjust.reasonRequiredUi'));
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
      setMessage(t('inventory.adjust.success'));
      await refresh();
      if (adjustWarehouseId) await loadBins(adjustWarehouseId);
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onCreateBin(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (!binWarehouseId) {
      setError(t('inventory.validation.selectWarehouse'));
      return;
    }
    const code = binCode.trim();
    if (!code) {
      setError(t('inventory.bins.codeRequired'));
      return;
    }
    try {
      await inventoryApi.createWarehouseBin(binWarehouseId, {
        code,
        name: binName.trim() || code,
      });
      setBinCode('');
      setBinName('');
      setMessage(t('inventory.bins.created'));
      await loadBins(binWarehouseId);
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setError(t('inventory.validation.selectItem'));
      return;
    }
    const code = lotCode.trim();
    if (!code) {
      setError(t('inventory.lots.codeRequired'));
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
      setMessage(t('inventory.lots.created'));
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('inventory.lots.updated'));
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteLot(lot: LotDto) {
    if (!window.confirm(t('inventory.lots.confirmDelete', { code: lot.code }))) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteLot(lot.id);
      if (editingLotId === lot.id) setEditingLotId(null);
      setMessage(t('inventory.lots.deleted', { code: lot.code }));
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onRestoreLot(lot: LotDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreLot(lot.id);
      setMessage(t('inventory.lots.restored', { code: lot.code }));
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onCreateTransferOrder(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(transferQty);
    if (!fromWarehouseId || !toWarehouseId || !transferItemId) {
      setError(t('inventory.transfer.selectWhItem'));
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      setError(t('inventory.transfer.sameWarehouseUi'));
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(t('inventory.transfer.qtyInvalidUi'));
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
      setMessage(t('inventory.transfer.created', { number: created.number }));
      setTransferReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await stockTransferOrderApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        await stockTransferOrderApi.submit(doc.id);
        setMessage(t('inventory.transfer.submitted', { number: doc.number }));
      } else if (action === 'receive') {
        const linesPayload: Array<{ lineId: string; quantity: number }> = [];
        for (const line of doc.lines) {
          const remaining =
            Number(line.shippedQuantity) - Number(line.receivedQuantity);
          if (remaining <= 1e-9) continue;
          const raw = receiveQtyByLine[line.id]?.trim();
          const qty = raw === undefined || raw === '' ? remaining : Number(raw);
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error(t('inventory.transfer.receiveQtyInvalidUi'));
          }
          if (qty > remaining + 1e-9) {
            throw new Error(t('inventory.transfer.receiveQtyExceedsUi'));
          }
          linesPayload.push({ lineId: line.id, quantity: qty });
        }
        if (!linesPayload.length) {
          throw new Error(t('inventory.transfer.nothingToReceiveUi'));
        }
        const updated = await stockTransferOrderApi.receive(doc.id, {
          lines: linesPayload,
        });
        setReceiveQtyByLine({});
        setMessage(t('inventory.transfer.received', { number: updated.number, status: updated.status }));
      } else {
        await stockTransferOrderApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setError(t('inventory.transfer.qtyInvalidUi'));
      return;
    }
    try {
      await inventoryApi.transferStock({
        itemId: instantItemId,
        fromWarehouseId: instantFromId,
        toWarehouseId: instantToId,
        quantity,
      });
      setMessage(t('inventory.instant.success'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  if (!initialLoadComplete) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <PageHeaderHeading href="/inventory">
              {t('inventory.pageTitle')}
            </PageHeaderHeading>
            <p className="lede">
              {t('inventory.pageLede')}
            </p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading={t('inventory.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/inventory">
            {t('inventory.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">
            {t('inventory.pageLede')}
          </p>
        </div>
      </div>
      <StatusBanner error={error} message={message} loading={loading ? t('common.refreshing') : null} />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('inventory.items.title')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-items"
              name="showDeletedItems"
              checked={showDeletedItems}
              onCheckedChange={(checked) => {
                setItemPage(1);
                setShowDeletedItems(checked === true);
              }}
            />
            <FieldLabel htmlFor="show-deleted-items">{t('common.showDeleted')}</FieldLabel>
          </Field>
        </div>
        {loading && !initialLoadComplete && items.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.sku')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('inventory.unit')}</TableHead>
                <TableHead>{t('inventory.category')}</TableHead>
                <TableHead className="num">{t('inventory.safetyStock')}</TableHead>
                <TableHead className="num">{t('inventory.reorderPoint')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                  <TableCell>{item.isActive ? t('common.active') : t('common.inactive')}</TableCell>
                  <TableCell className="flex flex-wrap gap-2">
                    {showDeletedItems ? (
                      <Button variant="secondary" onClick={() => void onRestoreItem(item)}>
                        {t('common.restore')}
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" onClick={() => startEditItem(item)}>
                          {t('common.edit')}
                        </Button>
                        <Button variant="ghost" onClick={() => void onDeleteItem(item)}>
                          {t('common.delete')}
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
            {t('common.name')}
            <Input name="itemName"
              className="field"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('inventory.unit')}
            <Input name="unit" className="field" value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </label>
          <label>
            {t('inventory.category')}
            <Input name="category"
              className="field"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('inventory.safetyStock')}
            <Input name="safetyStock"
              className="field"
              type="number"
              min="0"
              step="any"
              value={safetyStock}
              onChange={(e) => setSafetyStock(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('inventory.reorderPoint')}
            <Input name="reorderPoint"
              className="field"
              type="number"
              min="0"
              step="any"
              value={reorderPoint}
              onChange={(e) => setReorderPoint(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.items.create')}</Button>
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
              {t('common.name')}
              <Input name="editName"
                className="field"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('inventory.unit')}
              <Input name="editUnit"
                className="field"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                required
              />
            </label>
            <label>
              {t('inventory.category')}
              <Input name="editCategory"
                className="field"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('inventory.safetyStock')}
              <Input name="editSafetyStock"
                className="field"
                type="number"
                min="0"
                step="any"
                value={editSafetyStock}
                onChange={(e) => setEditSafetyStock(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('inventory.reorderPoint')}
              <Input name="editReorderPoint"
                className="field"
                type="number"
                min="0"
                step="any"
                value={editReorderPoint}
                onChange={(e) => setEditReorderPoint(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-active-item"
                name="editActive"
                checked={editActive}
                onCheckedChange={(checked) => setEditActive(checked === true)}
              />
              <FieldLabel htmlFor="edit-active-item">{t('common.active')}</FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">{t('inventory.items.save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingItemId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
        <Pager
          page={itemPage}
          totalPages={itemMeta?.totalPages ?? 1}
          total={itemMeta?.total ?? items.length}
          busy={pageBusy === 'items'}
          onChange={(page) => void loadItemsPage(page)}
        />
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('inventory.warehouses.title')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-warehouses"
              name="showDeletedWarehouses"
              checked={showDeletedWarehouses}
              onCheckedChange={(checked) => {
                setWarehousePage(1);
                setShowDeletedWarehouses(checked === true);
              }}
            />
            <FieldLabel htmlFor="show-deleted-warehouses">{t('common.showDeleted')}</FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('common.type')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {warehouses.map((warehouse) => (
              <TableRow key={warehouse.id}>
                <TableCell className="mono">{warehouse.code}</TableCell>
                <TableCell>{warehouse.name}</TableCell>
                <TableCell>{warehouse.isTransit ? t('inventory.warehouse.transit') : t('inventory.warehouse.normal')}</TableCell>
                <TableCell className="flex flex-wrap gap-2">
                  {warehouse.isTransit ? (
                    <span className="status-msg">{t('inventory.warehouse.system')}</span>
                  ) : showDeletedWarehouses ? (
                    <Button
                      variant="secondary"
                      onClick={() => void onRestoreWarehouse(warehouse)}
                    >
                      {t('common.restore')}
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => startEditWarehouse(warehouse)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => void onDeleteWarehouse(warehouse)}
                      >
                        {t('common.delete')}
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
            {t('common.encoding')}
            <Input name="whCode"
              className="field"
              value={whCode}
              onChange={(e) => setWhCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input name="whName"
              className="field"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.warehouses.create')}</Button>
          </div>
        </form>
        {editingWhId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateWarehouse}>
            <label>
              {t('common.encoding')}
              <Input name="editWhCode"
                className="field"
                value={editWhCode}
                onChange={(e) => setEditWhCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input name="editWhName"
                className="field"
                value={editWhName}
                onChange={(e) => setEditWhName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">{t('inventory.warehouses.save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingWhId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
        <Pager
          page={warehousePage}
          totalPages={warehouseMeta?.totalPages ?? 1}
          total={warehouseMeta?.total ?? warehouses.length}
          busy={pageBusy === 'warehouses'}
          onChange={(page) => void loadWarehousesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('inventory.bins.title')}</h2>
        <p className="status-msg mt-0">
          {t('inventory.bins.lede')}
        </p>
        <div className="form-grid mb-3">
          <label>
            {t('inventory.warehouse')}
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
          <p className="status-msg">{t('inventory.bins.empty')}</p>
        ) : (
          <Table className="table mb-3">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('inventory.bins.defaultCol')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(binsByWarehouse[binWarehouseId] ?? []).map((bin) => (
                <TableRow key={bin.id}>
                  <TableCell className="mono">{bin.code}</TableCell>
                  <TableCell>{bin.name}</TableCell>
                  <TableCell>{bin.isDefault ? t('common.yes') : '—'}</TableCell>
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
                              setMessage(t('inventory.bins.deleted', { code: bin.code }));
                              await loadBins(bin.warehouseId);
                            } catch (err) {
                              setError(formatPanelError(err, t));
                            }
                          })();
                        }}
                      >
                        {t('common.delete')}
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
            {t('common.encoding')}
            <Input name="binCode"
              className="field"
              value={binCode}
              onChange={(e) => setBinCode(e.target.value)}
              required
              maxLength={64}
            />
          </label>
          <label>
            {t('common.name')}
            <Input name="binName"
              className="field"
              value={binName}
              onChange={(e) => setBinName(e.target.value)}
              maxLength={200}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.bins.create')}</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('inventory.lots.title')}</h2>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              id="show-deleted-lots"
              name="showDeletedLots"
              checked={showDeletedLots}
              onCheckedChange={(checked) => {
                setLotPage(1);
                setShowDeletedLots(checked === true);
              }}
            />
            <FieldLabel htmlFor="show-deleted-lots">{t('common.showDeleted')}</FieldLabel>
          </label>
        </div>
        <p className="lede">
          {t('inventory.lots.lede')}
        </p>
        <div className="form-grid mb-3">
          <label>
            {t('inventory.lots.filterItem')}
            <NativeSelect
              name="lotFilterItemId"
              className="w-full"
              value={lotFilterItemId}
              onChange={(e) => {
                setLotPage(1);
                setLotFilterItemId(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {lots.length === 0 ? (
          <p className="status-msg">{t('inventory.lots.empty')}</p>
        ) : (
          <Table className="table mb-3">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('inventory.lot')}</TableHead>
                <TableHead>{t('inventory.expiryDate')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.notes')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                          {t('common.restore')}
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => startEditLot(lot)}
                          >
                            {t('common.edit')}
                          </Button>
                          <Button variant="ghost" onClick={() => void onDeleteLot(lot)}>
                            {t('common.delete')}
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
            {t('inventory.item')}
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
            {t('inventory.lotCode')}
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
            {t('inventory.expiryDate')}
            <Input
              name="lotExpiryDate"
              className="field"
              type="date"
              value={lotExpiryDate}
              onChange={(e) => setLotExpiryDate(e.target.value)}
            />
          </label>
          <label>
            {t('common.status')}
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
            {t('common.notes')}
            <Input
              name="lotNotes"
              className="field"
              value={lotNotes}
              onChange={(e) => setLotNotes(e.target.value)}
              maxLength={500}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.lots.create')}</Button>
          </div>
        </form>
        {editingLotId ? (
          <form className="form-grid mt-4" onSubmit={(e) => void onUpdateLot(e)}>
            <label>
              {t('inventory.lotCode')}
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
              {t('inventory.expiryDate')}
              <Input
                name="editLotExpiryDate"
                className="field"
                type="date"
                value={editLotExpiryDate}
                onChange={(e) => setEditLotExpiryDate(e.target.value)}
              />
            </label>
            <label>
              {t('common.status')}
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
              {t('common.notes')}
              <Input
                name="editLotNotes"
                className="field"
                value={editLotNotes}
                onChange={(e) => setEditLotNotes(e.target.value)}
                maxLength={500}
              />
            </label>
            <div className="form-actions">
              <Button type="submit">{t('inventory.lots.save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingLotId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
        <Pager
          page={lotPage}
          totalPages={lotMeta?.totalPages ?? 1}
          total={lotMeta?.total ?? lots.length}
          busy={pageBusy === 'lots'}
          onChange={(page) => void loadLots(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('inventory.levels.title')}</h2>
        <div className="form-grid mb-3">
          <label>
            {t('inventory.item')}
            <NativeSelect name="levelItemId"
              className="w-full"
              value={levelItemId}
              onChange={(e) => {
                setLevelPage(1);
                setLevelItemId(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect name="levelWarehouseId"
              className="w-full"
              value={levelWarehouseId}
              onChange={(e) => {
                setLevelPage(1);
                setLevelWarehouseId(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {warehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                  {warehouse.isTransit ? t('inventory.warehouse.transitSuffix') : ''}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
        {!initialLoadComplete && levels.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : levels.length === 0 ? (
          <p className="status-msg">{t('inventory.levels.empty')}</p>
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.sku')}</TableHead>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('inventory.warehouse')}</TableHead>
                <TableHead>{t('inventory.bin')}</TableHead>
                <TableHead>{t('inventory.lot')}</TableHead>
                <TableHead className="num">{t('inventory.onHand')}</TableHead>
                <TableHead className="num">{t('inventory.reserved')}</TableHead>
                <TableHead className="num">{t('inventory.available')}</TableHead>
                <TableHead>{t('inventory.levels.reorderHint')}</TableHead>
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
                        ? `${warehouse.code} · ${warehouse.name}${warehouse.isTransit ? t('inventory.warehouse.transitSuffix') : ''}`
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
                        ? t('inventory.levels.belowReorderPoint', { n: item?.reorderPoint ?? '' })
                        : '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={levelPage}
          totalPages={levelMeta?.totalPages ?? 1}
          total={levelMeta?.total ?? levels.length}
          busy={pageBusy === 'levels'}
          onChange={(page) => void loadLevels(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('inventory.reorder.title')}</h2>
        <p className="status-msg mt-0">
          {t('inventory.reorder.lede')}
        </p>
        <div className="form-grid mb-3">
          <label>
            {t('inventory.reorder.warehouseScope')}
            <NativeSelect name="reorderWarehouseId"
              className="w-full"
              value={reorderWarehouseId}
              onChange={(e) => {
                setReorderPage(1);
                setReorderWarehouseId(e.target.value);
              }}
            >
              <NativeSelectOption value="">{t('inventory.reorder.allWarehouses')}</NativeSelectOption>
              {fulfillmentWarehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.vendor')}
            <NativeSelect name="reorderVendorId"
              className="w-full"
              value={reorderVendorId}
              onChange={(e) => setReorderVendorId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.pleaseSelect')}</NativeSelectOption>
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
          <p className="status-msg">{t('inventory.reorder.empty')}</p>
        ) : (
          <>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Checkbox
                      name="reorder-select-all"
                      aria-label={t('inventory.reorder.selectAll')}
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
                  <TableHead>{t('inventory.sku')}</TableHead>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('inventory.available')}</TableHead>
                  <TableHead className="num">{t('inventory.reorder.openPo')}</TableHead>
                  <TableHead className="num">{t('inventory.reorder.projectedAvailable')}</TableHead>
                  <TableHead className="num">{t('inventory.reorderPoint')}</TableHead>
                  <TableHead className="num">{t('inventory.reorder.suggestedQty')}</TableHead>
                  <TableHead className="num">{t('inventory.reorder.unitPrice')}</TableHead>
                  <TableHead>{t('inventory.reorder.hint')}</TableHead>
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
                        aria-label={t('inventory.reorder.selectRow', { id: row.itemId })}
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
                    <TableCell>{row.belowSafety ? t('inventory.reorder.belowSafety') : t('inventory.reorder.belowReorder')}</TableCell>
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
                {busyId === 'reorder-po' ? t('inventory.reorder.generating') : t('inventory.reorder.createDraftPo')}
              </Button>
            </div>
          </>
        )}
        <Pager
          page={reorderPage}
          totalPages={reorderMeta?.totalPages ?? 1}
          total={reorderMeta?.total ?? reorderSuggestions.length}
          busy={pageBusy === 'reorder'}
          onChange={(page) => void loadReorderSuggestions(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('inventory.movements.title')}</h2>
        <p className="status-msg mt-0">{t('inventory.movements.lede')}</p>
        <div className="form-grid mb-3">
          <label>
            {t('inventory.item')}
            <NativeSelect name="filterItemId"
              className="w-full"
              value={filterItemId}
              onChange={(e) => setMovementFilter(setFilterItemId, e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect name="filterWarehouseId"
              className="w-full"
              value={filterWarehouseId}
              onChange={(e) => setMovementFilter(setFilterWarehouseId, e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {warehouses.map((warehouse) => (
                <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.type')}
            <NativeSelect name="filterType"
              className="w-full"
              value={filterType}
              onChange={(e) =>
                setMovementFilter(setFilterType, e.target.value as MovementTypeFilter)
              }
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {MOVEMENT_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {type}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.from')}
            <Input name="filterFrom"
              className="field"
              type="date"
              value={filterFrom}
              onChange={(e) => setMovementFilter(setFilterFrom, e.target.value)}
            />
          </label>
          <label>
            {t('common.to')}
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
          <p className="status-msg">{t('inventory.movements.empty')}</p>
        ) : (
          <Table className={movementsLoading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.time')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('inventory.warehouse')}</TableHead>
                <TableHead className="num">{t('inventory.quantity')}</TableHead>
                <TableHead>{t('inventory.reference')}</TableHead>
                <TableHead>{t('inventory.reason')}</TableHead>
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
              {t('common.pageStatus', { page: movementMeta.page, totalPages: movementMeta.totalPages, total: movementMeta.total })}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage <= 1 || movementsLoading}
              onClick={() => setMovementPage((p) => Math.max(1, p - 1))}
            >
              {t('common.prevPage')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage >= movementMeta.totalPages || movementsLoading}
              onClick={() => setMovementPage((p) => p + 1)}
            >
              {t('common.nextPage')}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="panel">
        <h2>{t('inventory.stocktake.title')}</h2>
        <p className="status-msg mt-0">
          {t('inventory.stocktake.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateStocktake}>
          <label>
            {t('inventory.warehouse')}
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
            {t('inventory.item')}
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
            {t('inventory.stocktake.countedQty')}
            <Input name="stkCounted"
              className="field"
              value={stkCounted}
              onChange={(e) => setStkCounted(e.target.value)}
              placeholder={t('inventory.stocktake.countedPlaceholder')}
            />
          </label>
          <label>
            {t('inventory.reason')}
            <Input name="stkReason"
              className="field"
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
                      line.countedQuantity == null ? '—' : String(line.countedQuantity);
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
                              {t('inventory.stocktake.enterCounts')}
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'refresh')}
                            >
                              {t('inventory.stocktake.refreshSystem')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'submit')}
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={busyId === doc.id}
                              onClick={() => void runStocktakeAction(doc, 'delete')}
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
                            variant="destructive"
                            disabled={busyId === doc.id}
                            onClick={() => void runStocktakeAction(doc, 'cancel')}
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
            <p className="status-msg m-0">{t('inventory.stocktake.editCounts')}</p>
            {(stocktakes.find((row) => row.id === editingStocktakeId)?.lines ?? []).map(
              (line) => {
                const item = itemMap.get(line.itemId);
                return (
                  <label key={line.id}>
                    {t('inventory.stocktake.systemQtyLabel', {
                      sku: item?.sku ?? shortId(line.itemId),
                      qty: line.systemQuantity,
                    })}
                    {' · '}
                    {t('inventory.bin')} {binMap.get(line.binId)?.code ?? shortId(line.binId)}
                    {' · '}
                    {t('inventory.lot')} {line.lotCode || '—'}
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
                {t('inventory.stocktake.saveCounts')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setEditingStocktakeId(null)}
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
          busy={pageBusy === 'stocktakes'}
          onChange={(page) => void loadStocktakes(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('inventory.adjust.title')}</h2>
        <form className="form-grid" onSubmit={onAdjust}>
          <label>
            {t('inventory.item')}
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
            {t('inventory.warehouse')}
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
            {t('inventory.bin')}
            <NativeSelect name="adjustBinId"
              className="w-full"
              value={adjustBinId}
              onChange={(e) => setAdjustBinId(e.target.value)}
            >
              <NativeSelectOption value="">{t('inventory.adjust.defaultBin')}</NativeSelectOption>
              {adjustBins.map((bin) => (
                <NativeSelectOption key={bin.id} value={bin.id}>
                  {bin.code}
                  {bin.isDefault ? t('inventory.bins.defaultSuffix') : ''} · {bin.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.lot')}
            <Input
              name="adjustLotCode"
              className="field"
              list="adjust-lot-suggestions"
              value={adjustLotCode}
              onChange={(e) => setAdjustLotCode(e.target.value)}
              placeholder={t('inventory.adjust.lotPlaceholder')}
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
            {t('inventory.adjust.signedQty')}
            <Input name="adjustQty"
              className="field"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('inventory.reason')}
            <Input name="adjustReason"
              className="field"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
              maxLength={200}
              placeholder={t('inventory.adjust.reasonPlaceholder')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.adjust.submit')}</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>{t('inventory.transfer.title')}</h2>
        <p className="lede">
          {t('inventory.transfer.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateTransferOrder}>
          <label>
            {t('inventory.fromWarehouse')}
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
            {t('inventory.toWarehouse')}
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
            {t('inventory.item')}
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
            {t('inventory.quantity')}
            <Input name="transferQty"
              className="field"
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('inventory.reasonOptional')}
            <Input name="transferReason"
              className="field"
              value={transferReason}
              onChange={(e) => setTransferReason(e.target.value)}
              maxLength={200}
              placeholder={t('inventory.transfer.reasonPlaceholder')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-trf'}>
              {t('inventory.transfer.createDraft')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void refresh()}>
              {t('common.refresh')}
            </Button>
          </div>
        </form>

        {transferOrders.length === 0 ? (
          <p className="status-msg">{t('inventory.transfer.empty')}</p>
        ) : (
          <Table className="data-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.transfer.route')}</TableHead>
                <TableHead>{t('inventory.lines')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                            {t('inventory.transfer.lineQty', {
                              q: line.quantity,
                              s: line.shippedQuantity,
                              r: line.receivedQuantity,
                            })}
                            {canReceive && remaining > 1e-9 ? (
                              <label className="ml-2 inline-flex items-center gap-1 text-sm">
                                {t('inventory.transfer.receiveThis')}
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
                              {t('inventory.transfer.submitApproval')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'delete')}
                            >
                              {t('common.delete')}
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
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'receive')}
                          >
                            {t('inventory.transfer.receive')}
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
        <h2>{t('inventory.instant.title')}</h2>
        <p className="lede">
          {t('inventory.instant.lede')}
        </p>
        <form className="form-grid" onSubmit={onInstantTransfer}>
          <label>
            {t('inventory.item')}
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
            {t('inventory.fromWarehouse')}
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
            {t('inventory.toWarehouse')}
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
            {t('inventory.quantity')}
            <Input name="instantQty"
              className="field"
              value={instantQty}
              onChange={(e) => setInstantQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.instant.submit')}</Button>
          </div>
        </form>
        <Pager
          page={transferOrdersPage}
          totalPages={transferOrdersMeta?.totalPages ?? 1}
          total={transferOrdersMeta?.total ?? transferOrders.length}
          busy={pageBusy === 'transfers'}
          onChange={(page) => void loadTransferOrders(page)}
        />
      </div>
    </div>
  );
}
