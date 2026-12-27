'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ItemDto,
  PageMeta,
  RoutingDto,
  WorkCenterDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, routingApi, workCenterApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { RoutingPanel } from './routing-panel';

export function ManufacturingRoutingSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [liveWorkCenters, setLiveWorkCenters] = useState<WorkCenterDto[]>([]);
  const [routings, setRoutings] = useState<RoutingDto[]>([]);
  const [routingPage, setRoutingPage] = useState(1);
  const [routingMeta, setRoutingMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, liveWorkCenterPage, pagedRoutings] = await Promise.all([
        inventoryApi
          .listItems({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        workCenterApi.list({ page: 1, pageSize: 100 }),
        routingApi.list({ page: 1, pageSize: 20 }),
      ]);
      setItems(nextItems.filter((row) => row.isActive));
      setLiveWorkCenters(liveWorkCenterPage.items);
      setRoutings(pagedRoutings.items);
      setRoutingPage(1);
      setRoutingMeta(pagedRoutings.meta);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadRoutingPage(page: number) {
    setPageBusy(true);
    setError(null);
    try {
      const paged = await routingApi.list({ page, pageSize: 20 });
      setRoutings(paged.items);
      setRoutingPage(page);
      setRoutingMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner
          error={error}
          message={message}
          loading={t('manufacturing.loading')}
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

      <RoutingPanel
        items={items}
        liveWorkCenters={liveWorkCenters}
        routings={routings}
        routingPage={routingPage}
        routingMeta={routingMeta}
        pageBusy={pageBusy}
        loading={loading}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadRoutingPage(page)}
      />
    </>
  );
}
