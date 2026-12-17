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
  Textarea,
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
import { parseSerialCodesInput } from './serial-codes';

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

export function InventoryTransferSection() {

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
  const [transferSerials, setTransferSerials] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferOrders, setTransferOrders] = useState<StockTransferDto[]>([]);
  const [transferOrdersPage, setTransferOrdersPage] = useState(1);
  const [transferOrdersMeta, setTransferOrdersMeta] = useState<PageMeta | null>(null);
  const [receiveQtyByLine, setReceiveQtyByLine] = useState<Record<string, string>>({});
  const [receiveSerialsByLine, setReceiveSerialsByLine] = useState<
    Record<string, string>
  >({});
  const [instantItemId, setInstantItemId] = useState('');
  const [instantFromId, setInstantFromId] = useState('');
  const [instantToId, setInstantToId] = useState('');
  const [instantQty, setInstantQty] = useState('1');
  const [instantSerials, setInstantSerials] = useState('');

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
    const transferItem = itemMap.get(transferItemId);
    let serialNumbers: string[] | undefined;
    if (transferItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(transferSerials);
      if (serialNumbers.length !== quantity) {
        setError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    setBusyId('create-trf');
    try {
      const created = await stockTransferOrderApi.create({
        fromWarehouseId,
        toWarehouseId,
        reason: transferReason.trim() || undefined,
        lines: [
          {
            itemId: transferItemId,
            quantity,
            ...(serialNumbers ? { serialNumbers } : {}),
          },
        ],
      });
      setMessage(t('inventory.transfer.created', { number: created.number }));
      setTransferReason('');
      setTransferSerials('');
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
        const linesPayload: Array<{
          lineId: string;
          quantity: number;
          serialNumbers?: string[];
        }> = [];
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
          const item = itemMap.get(line.itemId);
          const locked = line.serialNumbers ?? [];
          const isSerial = Boolean(item?.serialTracked) || locked.length > 0;
          const isFullRemaining = Math.abs(qty - remaining) <= 1e-9;
          let serialNumbers: string[] | undefined;
          if (isSerial) {
            const explicit = parseSerialCodesInput(receiveSerialsByLine[line.id]);
            if (explicit.length > 0) {
              if (explicit.length !== qty) {
                throw new Error(t('inventory.serial.codesRequired'));
              }
              serialNumbers = explicit;
            } else if (!isFullRemaining) {
              throw new Error(t('inventory.serial.codesRequired'));
            }
          }
          linesPayload.push({
            lineId: line.id,
            quantity: qty,
            ...(serialNumbers ? { serialNumbers } : {}),
          });
        }
        if (!linesPayload.length) {
          throw new Error(t('inventory.transfer.nothingToReceiveUi'));
        }
        const updated = await stockTransferOrderApi.receive(doc.id, {
          lines: linesPayload,
        });
        setReceiveQtyByLine({});
        setReceiveSerialsByLine({});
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
    const instantItem = itemMap.get(instantItemId);
    let serialNumbers: string[] | undefined;
    if (instantItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(instantSerials);
      if (serialNumbers.length !== quantity) {
        setError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    try {
      await inventoryApi.transferStock({
        itemId: instantItemId,
        fromWarehouseId: instantFromId,
        toWarehouseId: instantToId,
        quantity,
        ...(serialNumbers ? { serialNumbers } : {}),
      });
      setInstantSerials('');
      setMessage(t('inventory.instant.success'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }




  if (!initialLoadComplete) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('inventory.loading')} />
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
        <h2>{t('inventory.transfer.title')}</h2>
        <p className="lede">
          {t('inventory.transfer.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateTransferOrder}>
          <label>
            {t('inventory.fromWarehouse')}
            <NativeSelect name="fromWarehouseId" className="w-full"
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
            <NativeSelect name="toWarehouseId" className="w-full"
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
            <NativeSelect name="transferItemId" className="w-full"
              value={transferItemId}
              onChange={(e) => {
                setTransferItemId(e.target.value);
                setTransferSerials('');
              }}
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
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </label>
          {itemMap.get(transferItemId)?.serialTracked ? (
            <label>
              {t('inventory.serial.codesLabel')}
              <Textarea
                name="transferSerials"
                className="min-h-16 font-mono text-xs"
                value={transferSerials}
                onChange={(e) => setTransferSerials(e.target.value)}
                placeholder={t('inventory.serial.codesPlaceholder')}
              />
            </label>
          ) : null}
          <label>
            {t('inventory.reasonOptional')}
            <Input name="transferReason"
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
                              <div className="mt-1 flex flex-col gap-1">
                                <label className="inline-flex items-center gap-1 text-sm">
                                  {t('inventory.transfer.receiveThis')}
                                  <Input name="receiveQtyByLine"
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
                                {(item?.serialTracked ||
                                  (line.serialNumbers?.length ?? 0) > 0) ? (
                                  <Textarea
                                    name={`receiveSerials-${line.id}`}
                                    className="min-h-14 font-mono text-xs"
                                    value={receiveSerialsByLine[line.id] ?? ''}
                                    onChange={(e) =>
                                      setReceiveSerialsByLine((prev) => ({
                                        ...prev,
                                        [line.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={t(
                                      'inventory.serial.codesPlaceholder',
                                    )}
                                  />
                                ) : null}
                              </div>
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
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runTransferAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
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
                            variant="secondary"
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
            <NativeSelect name="instantItemId" className="w-full"
              value={instantItemId}
              onChange={(e) => {
                setInstantItemId(e.target.value);
                setInstantSerials('');
              }}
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
            <NativeSelect name="instantFromId" className="w-full"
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
            <NativeSelect name="instantToId" className="w-full"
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
              value={instantQty}
              onChange={(e) => setInstantQty(e.target.value)}
              required
            />
          </label>
          {itemMap.get(instantItemId)?.serialTracked ? (
            <label>
              {t('inventory.serial.codesLabel')}
              <Textarea
                name="instantSerials"
                className="min-h-16 font-mono text-xs"
                value={instantSerials}
                onChange={(e) => setInstantSerials(e.target.value)}
                placeholder={t('inventory.serial.codesPlaceholder')}
              />
            </label>
          ) : null}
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
    </>
  );
}
