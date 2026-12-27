'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ItemDto,
  ListStockMovementsQuery,
  PageMeta,
  ReorderSuggestionDto,
  StockLevelDto,
  StockMovementDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { ReorderSuggestionsPanel } from './reorder-suggestions-panel';
import { StockLevelsPanel } from './stock-levels-panel';
import {
  StockMovementsPanel,
  type MovementTypeFilter,
} from './stock-movements-panel';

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

export function InventoryStockSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [binsByWarehouse, setBinsByWarehouse] = useState<
    Record<string, WarehouseBinDto[]>
  >({});
  const [vendors, setVendors] = useState<VendorDto[]>([]);

  const [levels, setLevels] = useState<StockLevelDto[]>([]);
  const [levelPage, setLevelPage] = useState(1);
  const [levelMeta, setLevelMeta] = useState<PageMeta | null>(null);
  const [levelItemId, setLevelItemId] = useState('');
  const [levelWarehouseId, setLevelWarehouseId] = useState('');

  const [reorderSuggestions, setReorderSuggestions] = useState<
    ReorderSuggestionDto[]
  >([]);
  const [reorderPage, setReorderPage] = useState(1);
  const [reorderMeta, setReorderMeta] = useState<PageMeta | null>(null);
  const [reorderWarehouseId, setReorderWarehouseId] = useState('');

  const [movements, setMovements] = useState<StockMovementDto[]>([]);
  const [movementMeta, setMovementMeta] = useState<PageMeta | null>(null);
  const [movementPage, setMovementPage] = useState(1);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [filterItemId, setFilterItemId] = useState('');
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterType, setFilterType] = useState<MovementTypeFilter>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  const [loading, setLoading] = useState(true);
  const [refsReady, setRefsReady] = useState(false);
  const [levelsReady, setLevelsReady] = useState(false);
  const [reorderReady, setReorderReady] = useState(false);
  const [movementsReady, setMovementsReady] = useState(false);
  const hasLoaded = refsReady && levelsReady && reorderReady && movementsReady;
  const [pageBusy, setPageBusy] = useState<'levels' | 'reorder' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshRefs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, nextVendors] = await Promise.all([
        inventoryApi
          .listItems({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        purchaseApi
          .listVendors({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
      ]);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);

      // Resolve bin codes for stock-level rows (not bins CRUD UI).
      const binEntries = await Promise.all(
        nextWarehouses.map(async (warehouse) => {
          const bins = await inventoryApi.listWarehouseBins(warehouse.id);
          return [warehouse.id, bins] as const;
        }),
      );
      setBinsByWarehouse(Object.fromEntries(binEntries));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setRefsReady(true);
    }
  }, [t]);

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
        setLevelsReady(true);
      }
    },
    [levelItemId, levelWarehouseId, t],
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
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(null);
        setReorderReady(true);
      }
    },
    [reorderWarehouseId, t],
  );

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
      setMovementsReady(true);
    }
  }, [
    filterFrom,
    filterItemId,
    filterTo,
    filterType,
    filterWarehouseId,
    movementPage,
    t,
  ]);

  useEffect(() => {
    void refreshRefs();
  }, [refreshRefs]);

  useEffect(() => {
    void loadLevels();
  }, [loadLevels]);

  useEffect(() => {
    void loadReorderSuggestions();
  }, [loadReorderSuggestions]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  function setMovementFilter<T>(setter: (value: T) => void, value: T) {
    setter(value);
    setMovementPage(1);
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

      <StockLevelsPanel
        items={items}
        warehouses={warehouses}
        binsByWarehouse={binsByWarehouse}
        levels={levels}
        levelPage={levelPage}
        levelMeta={levelMeta}
        levelItemId={levelItemId}
        levelWarehouseId={levelWarehouseId}
        pageBusy={pageBusy === 'levels'}
        loading={loading}
        onLevelItemIdChange={(itemId) => {
          setLevelPage(1);
          setLevelItemId(itemId);
        }}
        onLevelWarehouseIdChange={(warehouseId) => {
          setLevelPage(1);
          setLevelWarehouseId(warehouseId);
        }}
        onLoadLevelsPage={(page) => void loadLevels(page)}
      />

      <ReorderSuggestionsPanel
        warehouses={warehouses}
        vendors={vendors}
        reorderSuggestions={reorderSuggestions}
        reorderPage={reorderPage}
        reorderMeta={reorderMeta}
        reorderWarehouseId={reorderWarehouseId}
        pageBusy={pageBusy === 'reorder'}
        onReorderWarehouseIdChange={(warehouseId) => {
          setReorderPage(1);
          setReorderWarehouseId(warehouseId);
        }}
        onLoadReorderPage={(page) => void loadReorderSuggestions(page)}
        onReloadReorder={() => loadReorderSuggestions(reorderPage)}
        onMessage={setMessage}
        onError={setError}
      />

      <StockMovementsPanel
        items={items}
        warehouses={warehouses}
        movements={movements}
        movementMeta={movementMeta}
        movementPage={movementPage}
        movementsLoading={movementsLoading}
        filterItemId={filterItemId}
        filterWarehouseId={filterWarehouseId}
        filterType={filterType}
        filterFrom={filterFrom}
        filterTo={filterTo}
        onFilterItemIdChange={(itemId) =>
          setMovementFilter(setFilterItemId, itemId)
        }
        onFilterWarehouseIdChange={(warehouseId) =>
          setMovementFilter(setFilterWarehouseId, warehouseId)
        }
        onFilterTypeChange={(type) => setMovementFilter(setFilterType, type)}
        onFilterFromChange={(from) => setMovementFilter(setFilterFrom, from)}
        onFilterToChange={(to) => setMovementFilter(setFilterTo, to)}
        onMovementPageChange={setMovementPage}
      />
    </>
  );
}
