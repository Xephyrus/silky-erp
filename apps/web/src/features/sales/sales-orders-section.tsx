'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CustomerDto,
  ItemDto,
  ListSalesOrdersQuery,
  PageMeta,
  SalesOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, purchaseApi, salesApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { SoCreatePanel } from './so-create-panel';
import { SoManagePanel } from './so-manage-panel';

export function SalesOrdersSection() {
  const t = useT();
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );

  const fetchOrders = useCallback(async () => {
    return salesApi.listOrders({
      page: orderPage,
      pageSize: 20,
      status: orderStatus
        ? (orderStatus as NonNullable<ListSalesOrdersQuery['status']>)
        : undefined,
      number: orderNumber.trim() || undefined,
      customerId: filterCustomerId || undefined,
      from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
      to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
    });
  }, [
    filterCustomerId,
    filterFrom,
    filterTo,
    orderNumber,
    orderPage,
    orderStatus,
  ]);

  /** Pagination/filter changes only refresh the SO page, not every panel list. */
  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setError(null);
    try {
      const pagedOrders = await fetchOrders();
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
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
      const [liveCustomerPage, nextItems, nextWarehouses, nextVendors, pagedOrders] =
        await Promise.all([
          salesApi.listCustomers({ page: 1, pageSize: 100 }),
          inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          inventoryApi
            .listWarehouses({ page: 1, pageSize: 100 })
            .then((paged) => paged.items),
          purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
          fetchOrders(),
        ]);
      setCustomers(liveCustomerPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setVendors(nextVendors);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [fetchOrders, t]);

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) return;
    void loadOrders();
  }, [loadOrders]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('sales.loading')} />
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

      <SoCreatePanel
        customers={customers}
        activeItems={activeItems}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />

      <SoManagePanel
        orders={orders}
        orderMeta={orderMeta}
        orderPage={orderPage}
        orderStatus={orderStatus}
        orderNumber={orderNumber}
        filterCustomerId={filterCustomerId}
        filterFrom={filterFrom}
        filterTo={filterTo}
        customers={customers}
        items={items}
        fulfillmentWarehouses={fulfillmentWarehouses}
        vendors={vendors}
        loading={loading}
        ordersLoading={ordersLoading}
        hasLoaded={hasLoaded}
        onOrderPageChange={setOrderPage}
        onOrderStatusChange={setOrderStatus}
        onOrderNumberChange={setOrderNumber}
        onFilterCustomerIdChange={setFilterCustomerId}
        onFilterFromChange={setFilterFrom}
        onFilterToChange={setFilterTo}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />
    </>
  );
}
