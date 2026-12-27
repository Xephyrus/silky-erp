'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ItemDto,
  PageMeta,
  WarehouseDto,
  WorkCenterDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, workCenterApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { WorkCenterCapacityPanel } from './work-center-capacity-panel';
import { WorkCenterPanel } from './work-center-panel';

export function ManufacturingResourcesSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [workCenters, setWorkCenters] = useState<WorkCenterDto[]>([]);
  const [liveWorkCenters, setLiveWorkCenters] = useState<WorkCenterDto[]>([]);
  const [workCenterPage, setWorkCenterPage] = useState(1);
  const [workCenterMeta, setWorkCenterMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<'work-centers' | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removedWorkCenterId, setRemovedWorkCenterId] = useState<string | null>(
    null,
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, pagedWorkCenters, liveWorkCenterPage] =
        await Promise.all([
          inventoryApi
            .listItems({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          inventoryApi
            .listWarehouses({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          workCenterApi.list({ page: 1, pageSize: 20 }),
          workCenterApi.list({ page: 1, pageSize: 100 }),
        ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setWorkCenters(pagedWorkCenters.items);
      setWorkCenterPage(1);
      setWorkCenterMeta(pagedWorkCenters.meta);
      setLiveWorkCenters(liveWorkCenterPage.items);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadWorkCenterPage(page: number) {
    setPageBusy('work-centers');
    setError(null);
    try {
      const paged = await workCenterApi.list({ page, pageSize: 20 });
      setWorkCenters(paged.items);
      setWorkCenterPage(page);
      setWorkCenterMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('manufacturing.loading')} />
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

      <WorkCenterPanel
        workCenters={workCenters}
        workCenterPage={workCenterPage}
        workCenterMeta={workCenterMeta}
        pageBusy={pageBusy === 'work-centers'}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadWorkCenterPage(page)}
        onDeletedWorkCenter={setRemovedWorkCenterId}
      />

      <WorkCenterCapacityPanel
        items={items}
        warehouses={warehouses}
        liveWorkCenters={liveWorkCenters}
        removedWorkCenterId={removedWorkCenterId}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
