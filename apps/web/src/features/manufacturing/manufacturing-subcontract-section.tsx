'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@silky/ui';
import type {
  BomDto,
  ItemDto,
  PageMeta,
  SubcontractOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import {
  bomApi,
  inventoryApi,
  purchaseApi,
  subcontractOrderApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  SubcontractCreateListPanel,
  type SubcontractConfirmAction,
} from './subcontract-create-list-panel';
import { SubcontractManagePanel } from './subcontract-manage-panel';

export function ManufacturingSubcontractSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [orders, setOrders] = useState<SubcontractOrderDto[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manageOrderId, setManageOrderId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    id: string;
    action: SubcontractConfirmAction;
  } | null>(null);

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const vendorMap = useMemo(
    () => new Map(vendors.map((v) => [v.id, v])),
    [vendors],
  );
  const activeBoms = useMemo(
    () => boms.filter((bom) => bom.isActive),
    [boms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((wh) => !wh.isTransit),
    [warehouses],
  );
  const manageOrder = useMemo(
    () => orders.find((row) => row.id === manageOrderId) ?? null,
    [manageOrderId, orders],
  );

  const loadOrdersPage = useCallback(async (nextPage: number) => {
    setPageBusy(true);
    setError(null);
    try {
      const result = await subcontractOrderApi.list({
        page: nextPage,
        pageSize: 20,
      });
      setOrders(result.items);
      setMeta(result.meta);
      setPage(result.meta.page);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(false);
    }
  }, [t]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemPage, whPage, vendorPage, bomPage, orderPage] =
        await Promise.all([
          inventoryApi.listItems({ page: 1, pageSize: 100 }),
          inventoryApi.listWarehouses({ page: 1, pageSize: 100 }),
          purchaseApi.listVendors({ page: 1, pageSize: 100 }),
          bomApi.list({ page: 1, pageSize: 100 }),
          subcontractOrderApi.list({ page: 1, pageSize: 20 }),
        ]);
      setItems(itemPage.items);
      setWarehouses(whPage.items);
      setVendors(vendorPage.items);
      setBoms(bomPage.items);
      setOrders(orderPage.items);
      setMeta(orderPage.meta);
      setPage(orderPage.meta.page);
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

  async function runListAction(
    id: string,
    action: 'submit' | SubcontractConfirmAction,
  ) {
    setBusyId(`${action}-${id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'submit') {
        const updated = await subcontractOrderApi.submit(id);
        setMessage(
          t('manufacturing.subcontract.submitted', { number: updated.number }),
        );
      } else if (action === 'cancel') {
        const updated = await subcontractOrderApi.cancel(id);
        setMessage(
          t('manufacturing.subcontract.cancelled', { number: updated.number }),
        );
      } else {
        const row = orders.find((o) => o.id === id);
        await subcontractOrderApi.delete(id);
        setMessage(
          t('manufacturing.subcontract.deleted', {
            number: row?.number ?? id.slice(0, 8),
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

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

      <SubcontractCreateListPanel
        orders={orders}
        page={page}
        meta={meta}
        pageBusy={pageBusy}
        listBusyId={busyId}
        loading={loading}
        itemMap={itemMap}
        vendorMap={vendorMap}
        activeBoms={activeBoms}
        vendors={vendors}
        fulfillmentWarehouses={fulfillmentWarehouses}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(next) => {
          void loadOrdersPage(next);
        }}
        onManage={setManageOrderId}
        onRequestConfirm={setPendingConfirm}
        onSubmit={(id) => void runListAction(id, 'submit')}
      />

      <SubcontractManagePanel
        order={manageOrder}
        open={manageOrderId != null}
        onOpenChange={(open) => {
          if (!open) setManageOrderId(null);
        }}
        itemMap={itemMap}
        vendorMap={vendorMap}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
      />

      <AlertDialog
        open={pendingConfirm != null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingConfirm?.action === 'delete'
                ? t('common.confirmDeleteTitle')
                : t('manufacturing.subcontract.confirmCancel')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingConfirm?.action === 'delete'
                ? t('manufacturing.subcontract.confirmDelete')
                : t('manufacturing.subcontract.confirmCancel')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.close')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingConfirm != null &&
                busyId === `${pendingConfirm.action}-${pendingConfirm.id}`
              }
              onClick={() => {
                const pending = pendingConfirm;
                if (!pending) return;
                setPendingConfirm(null);
                void runListAction(pending.id, pending.action);
              }}
            >
              {pendingConfirm?.action === 'delete'
                ? t('common.confirmDeleteAction')
                : t('common.yes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
