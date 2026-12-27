'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ItemDto,
  ListPurchaseOrdersQuery,
  PageMeta,
  PurchaseOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, purchaseApi, salesApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { PoCreatePanel } from './po-create-panel';
import { PoManagePanel } from './po-manage-panel';

export function PurchaseOrdersSection() {
  const t = useT();
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterVendorId, setFilterVendorId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [salesOrderNumberById, setSalesOrderNumberById] = useState<Map<string, string>>(
    () => new Map(),
  );

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );

  const fetchOrders = useCallback(async () => {
    const pagedOrders = await purchaseApi.listOrders({
      page: orderPage,
      pageSize: 20,
      status: orderStatus
        ? (orderStatus as NonNullable<ListPurchaseOrdersQuery['status']>)
        : undefined,
      number: orderNumber.trim() || undefined,
      vendorId: filterVendorId || undefined,
      from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
      to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
    });
    const linkedSoIds = [
      ...new Set(
        pagedOrders.items
          .map((order) => order.salesOrderId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    let nextSoNumbers = new Map<string, string>();
    if (linkedSoIds.length) {
      const soPage = await salesApi.listOrders({ page: 1, pageSize: 20 });
      nextSoNumbers = new Map(
        soPage.items.map((order) => [order.id, order.number] as const),
      );
    }
    return { pagedOrders, nextSoNumbers };
  }, [
    filterFrom,
    filterTo,
    filterVendorId,
    orderNumber,
    orderPage,
    orderStatus,
  ]);

  /** Pagination/filter changes only refresh the PO page, not master lists. */
  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setError(null);
    try {
      const { pagedOrders, nextSoNumbers } = await fetchOrders();
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setSalesOrderNumberById(nextSoNumbers);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setOrdersLoading(false);
    }
  }, [fetchOrders, t]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveVendorPage, nextItems, nextWarehouses, { pagedOrders, nextSoNumbers }] =
        await Promise.all([
          purchaseApi.listVendors({ page: 1, pageSize: 100 }),
          inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          inventoryApi
            .listWarehouses({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          fetchOrders(),
        ]);

      setVendors(liveVendorPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setSalesOrderNumberById(nextSoNumbers);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [fetchOrders, t]);

  useEffect(() => {
    if (initialLoadStarted.current) {
      return;
    }
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) {
      return;
    }
    void loadOrders();
  }, [loadOrders]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('purchase.loading')} />
        <PageContentLoading />
      </>
    );
  }

  return (
    <>
      <StatusBanner
        error={error}
        message={message}
        loading={loading || ordersLoading ? t('common.refreshing') : null}
      />

      <PoCreatePanel
        vendors={vendors}
        activeItems={activeItems}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />

      <PoManagePanel
        orders={orders}
        orderMeta={orderMeta}
        orderPage={orderPage}
        orderStatus={orderStatus}
        orderNumber={orderNumber}
        filterVendorId={filterVendorId}
        filterFrom={filterFrom}
        filterTo={filterTo}
        vendors={vendors}
        items={items}
        fulfillmentWarehouses={fulfillmentWarehouses}
        salesOrderNumberById={salesOrderNumberById}
        loading={loading}
        ordersLoading={ordersLoading}
        hasLoaded={hasLoaded}
        onOrderPageChange={setOrderPage}
        onOrderStatusChange={setOrderStatus}
        onOrderNumberChange={setOrderNumber}
        onFilterVendorIdChange={setFilterVendorId}
        onFilterFromChange={setFilterFrom}
        onFilterToChange={setFilterTo}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
