'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BomDto, ItemDto, VendorDto, WarehouseDto } from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { bomApi, inventoryApi, purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { MrpPanel } from './mrp-panel';

export function ManufacturingMrpSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [liveBoms, setLiveBoms] = useState<BomDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeBoms = useMemo(
    () => liveBoms.filter((row) => row.isActive),
    [liveBoms],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, liveBomPage, nextVendors] =
        await Promise.all([
          inventoryApi
            .listItems({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          inventoryApi
            .listWarehouses({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          bomApi.list({ page: 1, pageSize: 100 }),
          purchaseApi
            .listVendors({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
        ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setLiveBoms(liveBomPage.items);
      setVendors(nextVendors);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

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

      <MrpPanel
        items={items}
        warehouses={warehouses}
        activeBoms={activeBoms}
        vendors={vendors}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
