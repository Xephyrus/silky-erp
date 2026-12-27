'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BomDto, ItemDto, PageMeta } from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { bomApi, inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { BomPanel } from './bom-panel';

export function ManufacturingBomSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [liveBoms, setLiveBoms] = useState<BomDto[]>([]);
  const [bomPage, setBomPage] = useState(1);
  const [bomMeta, setBomMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, pagedBoms, liveBomPage] = await Promise.all([
        inventoryApi
          .listItems({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        bomApi.list({ page: 1, pageSize: 20 }),
        bomApi.list({ page: 1, pageSize: 100 }),
      ]);
      setItems(nextItems.filter((row) => row.isActive));
      setBoms(pagedBoms.items);
      setBomPage(1);
      setBomMeta(pagedBoms.meta);
      setLiveBoms(liveBomPage.items);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadBomPage(page: number) {
    setPageBusy(true);
    setError(null);
    try {
      const paged = await bomApi.list({ page, pageSize: 20 });
      setBoms(paged.items);
      setBomPage(page);
      setBomMeta(paged.meta);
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

      <BomPanel
        items={items}
        boms={boms}
        liveBoms={liveBoms}
        bomPage={bomPage}
        bomMeta={bomMeta}
        pageBusy={pageBusy}
        loading={loading}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadBomPage(page)}
      />
    </>
  );
}
