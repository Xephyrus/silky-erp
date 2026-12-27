'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmployeeStatus, SalesOrderStatus } from '@silky/common';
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
  EmployeeDto,
  ItemDto,
  PageMeta,
  SalesOrderDto,
  WarehouseDto,
  WorkOrderDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import {
  bomApi,
  employeeApi,
  inventoryApi,
  salesApi,
  workOrderApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  WorkOrderCreateListPanel,
  type WorkOrderConfirmAction,
} from './work-order-create-list-panel';
import { WorkOrderManageDialog } from './work-order-manage-dialog';

export function ManufacturingWorkOrdersSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [liveBoms, setLiveBoms] = useState<BomDto[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
  const [workOrdersPage, setWorkOrdersPage] = useState(1);
  const [workOrdersMeta, setWorkOrdersMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<'work-orders' | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [firmSalesOrders, setFirmSalesOrders] = useState<SalesOrderDto[]>([]);
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [manageWoId, setManageWoId] = useState<string | null>(null);
  const [pendingWoConfirm, setPendingWoConfirm] = useState<{
    id: string;
    action: WorkOrderConfirmAction;
  } | null>(null);

  const itemMap = useMemo(
    () => new Map(items.map((row) => [row.id, row])),
    [items],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((row) => [row.id, row])),
    [warehouses],
  );
  const activeBoms = useMemo(
    () => liveBoms.filter((row) => row.isActive),
    [liveBoms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((row) => !row.isTransit),
    [warehouses],
  );
  const manageWo = useMemo(
    () => workOrders.find((row) => row.id === manageWoId) ?? null,
    [manageWoId, workOrders],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextItems,
        nextWarehouses,
        liveBomPage,
        pagedWorkOrders,
        nextEmployees,
        confirmedSo,
        partialSo,
      ] = await Promise.all([
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        bomApi.list({ page: 1, pageSize: 100 }),
        workOrderApi.list({ page: 1, pageSize: 20 }),
        employeeApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as EmployeeDto[]),
        salesApi.listOrders({
          status: SalesOrderStatus.CONFIRMED,
          page: 1,
          pageSize: 100,
        }),
        salesApi.listOrders({
          status: SalesOrderStatus.PARTIALLY_SHIPPED,
          page: 1,
          pageSize: 100,
        }),
      ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setLiveBoms(liveBomPage.items);
      setWorkOrders(pagedWorkOrders.items);
      setWorkOrdersPage(1);
      setWorkOrdersMeta(pagedWorkOrders.meta);
      setEmployees(
        nextEmployees.filter((row) => row.status === EmployeeStatus.ACTIVE),
      );
      setFirmSalesOrders([...confirmedSo.items, ...partialSo.items]);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadWorkOrdersPage(page: number) {
    setPageBusy('work-orders');
    setError(null);
    try {
      const paged = await workOrderApi.list({ page, pageSize: 20 });
      setWorkOrders(paged.items);
      setWorkOrdersPage(page);
      setWorkOrdersMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function runWoListAction(
    id: string,
    action: 'submit' | WorkOrderConfirmAction,
  ) {
    setBusyId(`${action}-${id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'submit') {
        const updated = await workOrderApi.submit(id);
        setMessage(
          t('inventory.transfer.submitted', { number: updated.number }),
        );
      } else if (action === 'cancel') {
        const updated = await workOrderApi.cancel(id);
        setMessage(t('inventory.docCancelled', { number: updated.number }));
      } else {
        await workOrderApi.delete(id);
        setMessage(t('manufacturing.workOrder.draftDeleted'));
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

      <WorkOrderCreateListPanel
        workOrders={workOrders}
        workOrdersPage={workOrdersPage}
        workOrdersMeta={workOrdersMeta}
        pageBusy={pageBusy === 'work-orders'}
        listBusyId={busyId}
        loading={loading}
        itemMap={itemMap}
        warehouseMap={warehouseMap}
        activeBoms={activeBoms}
        fulfillmentWarehouses={fulfillmentWarehouses}
        firmSalesOrders={firmSalesOrders}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadWorkOrdersPage(page)}
        onManage={setManageWoId}
        onRequestConfirm={setPendingWoConfirm}
        onSubmit={(id) => void runWoListAction(id, 'submit')}
      />

      <WorkOrderManageDialog
        wo={manageWo}
        open={manageWoId != null}
        onOpenChange={(open) => {
          if (!open) setManageWoId(null);
        }}
        itemMap={itemMap}
        warehouseMap={warehouseMap}
        employees={employees}
        listBusyId={busyId}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onRequestConfirm={setPendingWoConfirm}
      />

      <AlertDialog
        open={pendingWoConfirm != null}
        onOpenChange={(open) => {
          if (!open) setPendingWoConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingWoConfirm?.action === 'delete'
                ? t('common.confirmDeleteTitle')
                : t('manufacturing.workOrder.confirmCancel')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingWoConfirm?.action === 'delete'
                ? t('manufacturing.workOrder.confirmDeleteDraft')
                : t('manufacturing.workOrder.confirmCancel')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.close')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingWoConfirm != null &&
                busyId ===
                  `${pendingWoConfirm.action}-${pendingWoConfirm.id}`
              }
              onClick={() => {
                const pending = pendingWoConfirm;
                if (!pending) return;
                setPendingWoConfirm(null);
                void runWoListAction(pending.id, pending.action);
              }}
            >
              {pendingWoConfirm?.action === 'delete'
                ? t('common.confirmDeleteAction')
                : t('common.yes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
