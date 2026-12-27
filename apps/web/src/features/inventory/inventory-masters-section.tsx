'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ItemDto,
  LotDto,
  PageMeta,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { BinsPanel } from './bins-panel';
import { ItemsPanel } from './items-panel';
import { LotsPanel } from './lots-panel';
import { WarehousesPanel } from './warehouses-panel';

export function InventoryMastersSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [itemPage, setItemPage] = useState(1);
  const [itemMeta, setItemMeta] = useState<PageMeta | null>(null);
  const [liveItems, setLiveItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [warehousePage, setWarehousePage] = useState(1);
  const [warehouseMeta, setWarehouseMeta] = useState<PageMeta | null>(null);
  const [liveWarehouses, setLiveWarehouses] = useState<WarehouseDto[]>([]);
  const [binsByWarehouse, setBinsByWarehouse] = useState<
    Record<string, WarehouseBinDto[]>
  >({});
  const [binWarehouseId, setBinWarehouseId] = useState('');
  const [lots, setLots] = useState<LotDto[]>([]);
  const [lotPage, setLotPage] = useState(1);
  const [lotMeta, setLotMeta] = useState<PageMeta | null>(null);
  const [showDeletedItems, setShowDeletedItems] = useState(false);
  const [showDeletedWarehouses, setShowDeletedWarehouses] = useState(false);
  const [showDeletedLots, setShowDeletedLots] = useState(false);
  const [lotFilterItemId, setLotFilterItemId] = useState('');
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mastersLoaded, setMastersLoaded] = useState(false);
  const [lotsLoaded, setLotsLoaded] = useState(false);
  const hasLoaded = mastersLoaded && lotsLoaded;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        setLotsLoaded(true);
      }
    },
    [lotFilterItemId, showDeletedLots, t],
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
      ]);
      setItems(pagedItems.items);
      setItemPage(1);
      setItemMeta(pagedItems.meta);
      setLiveItems(liveItemPage.items);
      setWarehouses(pagedWarehouses.items);
      setWarehousePage(1);
      setWarehouseMeta(pagedWarehouses.meta);
      setLiveWarehouses(liveWarehousePage.items);

      const operable = liveWarehousePage.items.filter(
        (warehouse) => !warehouse.isTransit,
      );
      setBinWarehouseId((value) => value || operable[0]?.id || '');
      setMastersLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [showDeletedItems, showDeletedWarehouses, t]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshMasters(), loadLots()]);
  }, [loadLots, refreshMasters]);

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

  useEffect(() => {
    void refreshMasters();
  }, [refreshMasters]);

  useEffect(() => {
    void loadLots();
  }, [loadLots]);

  useEffect(() => {
    if (!binWarehouseId) return;
    void loadBins(binWarehouseId);
  }, [binWarehouseId, loadBins]);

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

      <ItemsPanel
        items={items}
        itemPage={itemPage}
        itemMeta={itemMeta}
        showDeletedItems={showDeletedItems}
        pageBusy={pageBusy === 'items'}
        loading={loading}
        onShowDeletedChange={(checked) => {
          setItemPage(1);
          setShowDeletedItems(checked);
        }}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadItemsPage(page)}
      />

      <WarehousesPanel
        warehouses={warehouses}
        warehousePage={warehousePage}
        warehouseMeta={warehouseMeta}
        showDeletedWarehouses={showDeletedWarehouses}
        pageBusy={pageBusy === 'warehouses'}
        onShowDeletedChange={(checked) => {
          setWarehousePage(1);
          setShowDeletedWarehouses(checked);
        }}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadWarehousesPage(page)}
      />

      <BinsPanel
        liveWarehouses={liveWarehouses}
        binsByWarehouse={binsByWarehouse}
        binWarehouseId={binWarehouseId}
        onBinWarehouseChange={setBinWarehouseId}
        onLoadBins={(warehouseId) => void loadBins(warehouseId)}
        onMessage={setMessage}
        onError={setError}
      />

      <LotsPanel
        items={items}
        liveItems={liveItems}
        lots={lots}
        lotPage={lotPage}
        lotMeta={lotMeta}
        showDeletedLots={showDeletedLots}
        lotFilterItemId={lotFilterItemId}
        pageBusy={pageBusy === 'lots'}
        onShowDeletedChange={(checked) => {
          setLotPage(1);
          setShowDeletedLots(checked);
        }}
        onLotFilterItemChange={(itemId) => {
          setLotPage(1);
          setLotFilterItemId(itemId);
        }}
        onLoadLots={(page) => void loadLots(page)}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
