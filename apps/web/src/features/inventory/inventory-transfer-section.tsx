'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ItemDto,
  PageMeta,
  StockTransferDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, stockTransferOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { InstantTransferPanel } from './instant-transfer-panel';
import { TransferOrdersPanel } from './transfer-orders-panel';

export function InventoryTransferSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [transferOrders, setTransferOrders] = useState<StockTransferDto[]>([]);
  const [transferOrdersPage, setTransferOrdersPage] = useState(1);
  const [transferOrdersMeta, setTransferOrdersMeta] = useState<PageMeta | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refsReady, setRefsReady] = useState(false);
  const [transfersReady, setTransfersReady] = useState(false);
  const hasLoaded = refsReady && transfersReady;
  const [pageBusy, setPageBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setRefsReady(true);
    }
  }, [t]);

  const loadTransferOrders = useCallback(
    async (page = 1) => {
      setPageBusy(true);
      try {
        const paged = await stockTransferOrderApi.list({ page, pageSize: 20 });
        setTransferOrders(paged.items);
        setTransferOrdersPage(page);
        setTransferOrdersMeta(paged.meta);
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setPageBusy(false);
        setTransfersReady(true);
      }
    },
    [t],
  );

  const refresh = useCallback(async () => {
    await Promise.all([refreshRefs(), loadTransferOrders(transferOrdersPage)]);
  }, [loadTransferOrders, refreshRefs, transferOrdersPage]);

  useEffect(() => {
    void refreshRefs();
  }, [refreshRefs]);

  useEffect(() => {
    void loadTransferOrders();
  }, [loadTransferOrders]);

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

      <TransferOrdersPanel
        activeItems={activeItems}
        fulfillmentWarehouses={fulfillmentWarehouses}
        itemMap={itemMap}
        warehouseMap={warehouseMap}
        transferOrders={transferOrders}
        transferOrdersPage={transferOrdersPage}
        transferOrdersMeta={transferOrdersMeta}
        pageBusy={pageBusy}
        onRefresh={refresh}
        onLoadPage={(page) => void loadTransferOrders(page)}
        onMessage={setMessage}
        onError={setError}
      />

      <InstantTransferPanel
        activeItems={activeItems}
        fulfillmentWarehouses={fulfillmentWarehouses}
        itemMap={itemMap}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
