'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
import {
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type {
  BomDto,
  ItemDto,
  PageMeta,
  SalesOrderDto,
  WarehouseDto,
  WorkOrderDto,
} from '@silky/contracts';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { workOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export type WorkOrderConfirmAction = 'cancel' | 'delete';

type WorkOrderCreateListPanelProps = {
  workOrders: WorkOrderDto[];
  workOrdersPage: number;
  workOrdersMeta: PageMeta | null;
  pageBusy: boolean;
  listBusyId: string | null;
  loading: boolean;
  itemMap: Map<string, ItemDto>;
  warehouseMap: Map<string, WarehouseDto>;
  activeBoms: BomDto[];
  fulfillmentWarehouses: WarehouseDto[];
  firmSalesOrders: SalesOrderDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
  onManage: (id: string) => void;
  onRequestConfirm: (pending: {
    id: string;
    action: WorkOrderConfirmAction;
  }) => void;
  onSubmit: (id: string) => void;
};

export function WorkOrderCreateListPanel({
  workOrders,
  workOrdersPage,
  workOrdersMeta,
  pageBusy,
  listBusyId,
  loading,
  itemMap,
  warehouseMap,
  activeBoms,
  fulfillmentWarehouses,
  firmSalesOrders,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
  onManage,
  onRequestConfirm,
  onSubmit,
}: WorkOrderCreateListPanelProps) {
  const t = useT();
  const [woBomId, setWoBomId] = useState('');
  const [woDueDate, setWoDueDate] = useState('');
  const [woWarehouseId, setWoWarehouseId] = useState('');
  const [woPlannedQty, setWoPlannedQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  /** Encoded as `${salesOrderId}::${salesOrderLineId}` or empty. */
  const [woPegKey, setWoPegKey] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  const selectedWoBom = useMemo(
    () => activeBoms.find((bom) => bom.id === woBomId) ?? null,
    [activeBoms, woBomId],
  );

  const peggableSoLines = useMemo(() => {
    if (!selectedWoBom || !woWarehouseId) return [];
    const options: Array<{
      key: string;
      label: string;
    }> = [];
    for (const order of firmSalesOrders) {
      if (order.warehouseId !== woWarehouseId) continue;
      for (const line of order.lines ?? []) {
        if (line.itemId !== selectedWoBom.itemId) continue;
        const open = Number(line.quantity) - Number(line.shippedQuantity);
        if (!(open > 1e-9)) continue;
        options.push({
          key: `${order.id}::${line.id}`,
          label: `${order.number} · ${itemMap.get(line.itemId)?.sku ?? line.itemId} · open ${open}`,
        });
      }
    }
    return options;
  }, [firmSalesOrders, itemMap, selectedWoBom, woWarehouseId]);

  async function onSubmitWorkOrder(event: SubmitEvent) {
    event.preventDefault();
    setCreateBusy(true);
    onError(null);
    onMessage(null);
    try {
      let salesOrderId: string | undefined;
      let salesOrderLineId: string | undefined;
      if (woPegKey) {
        const [soId, lineId] = woPegKey.split('::');
        salesOrderId = soId;
        salesOrderLineId = lineId;
      }
      const created = await workOrderApi.create({
        bomId: woBomId,
        warehouseId: woWarehouseId,
        plannedQuantity: Number(woPlannedQty),
        notes: woNotes.trim() || undefined,
        dueDate: woDueDate.trim() || undefined,
        salesOrderId,
        salesOrderLineId,
      });
      onMessage(
        t('manufacturing.workOrder.created', { number: created.number }),
      );
      setWoBomId('');
      setWoPlannedQty('1');
      setWoNotes('');
      setWoDueDate('');
      setWoPegKey('');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setCreateBusy(false);
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar">
        <h2>{t('manufacturing.workOrder.title')}</h2>
      </div>

      <form className="form-grid mb-4" onSubmit={onSubmitWorkOrder}>
        <label>
          {t('manufacturing.bom.title')}
          <NativeSelect className="w-full"
            value={woBomId}
            onChange={(e) => {
              setWoBomId(e.target.value);
              setWoPegKey('');
            }}
            required
          >
            <NativeSelectOption value="">
              {t('manufacturing.mrp.selectActiveBom')}
            </NativeSelectOption>
            {activeBoms.map((bom) => (
              <NativeSelectOption key={bom.id} value={bom.id}>
                {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.warehouse')}
          <NativeSelect className="w-full"
            value={woWarehouseId}
            onChange={(e) => {
              setWoWarehouseId(e.target.value);
              setWoPegKey('');
            }}
            required
          >
            <NativeSelectOption value="">
              {t('inventory.validation.selectWarehouse')}
            </NativeSelectOption>
            {fulfillmentWarehouses.map((wh) => (
              <NativeSelectOption key={wh.id} value={wh.id}>
                {wh.code} · {wh.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('manufacturing.workOrder.plannedQty')}
          <Input
            type="number"
            min="0.0001"
            step="any"
            value={woPlannedQty}
            onChange={(e) => setWoPlannedQty(e.target.value)}
            required
          />
        </label>
        <label>
          {t('manufacturing.workOrder.dueDate')}
          <Input
            type="date"
            value={woDueDate}
            onChange={(e) => setWoDueDate(e.target.value)}
          />
        </label>
        <label>
          {t('manufacturing.workOrder.pegSoLine')}
          <NativeSelect className="w-full"
            value={woPegKey}
            onChange={(e) => setWoPegKey(e.target.value)}
          >
            <NativeSelectOption value="">
              {t('manufacturing.workOrder.pegNone')}
            </NativeSelectOption>
            {peggableSoLines.map((opt) => (
              <NativeSelectOption key={opt.key} value={opt.key}>
                {opt.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('common.notes')}
          <Input
            value={woNotes}
            onChange={(e) => setWoNotes(e.target.value)}
          />
        </label>
        <div className="form-actions col-span-full">
          <Button type="submit" disabled={createBusy}>
            {t('manufacturing.workOrder.create')}
          </Button>
        </div>
      </form>

      {loading && !workOrders.length ? (
        <TableSkeleton />
      ) : workOrders.length === 0 ? (
        <p className="status-msg">{t('manufacturing.workOrder.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('manufacturing.finished')}</TableHead>
              <TableHead>{t('inventory.warehouse')}</TableHead>
              <TableHead>{t('manufacturing.workOrder.col.peg')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="num">
                {t('manufacturing.workOrder.col.planned')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.workOrder.col.completed')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.workOrder.col.scraped')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.workOrder.col.wip')}
              </TableHead>
              <TableHead>{t('manufacturing.workOrder.col.issue')}</TableHead>
              <TableHead>{t('manufacturing.workOrder.col.ops')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {workOrders.map((wo) => {
              const canIssue =
                wo.status === WorkOrderStatus.RELEASED ||
                wo.status === WorkOrderStatus.IN_PROGRESS;
              const pendingOps = (wo.operations ?? []).filter(
                (op) => op.status === WorkOrderOperationStatus.PENDING,
              ).length;
              return (
                <TableRow key={wo.id}>
                  <TableCell>{wo.number}</TableCell>
                  <TableCell>
                    {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                  </TableCell>
                  <TableCell>
                    {warehouseMap.get(wo.warehouseId)?.code ?? wo.warehouseId}
                  </TableCell>
                  <TableCell className="mono">
                    {wo.salesOrderId
                      ? firmSalesOrders.find((so) => so.id === wo.salesOrderId)
                          ?.number ?? wo.salesOrderId.slice(0, 8)
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={wo.status} />
                  </TableCell>
                  <TableCell className="num">{wo.plannedQuantity}</TableCell>
                  <TableCell className="num">{wo.completedQuantity}</TableCell>
                  <TableCell className="num">
                    {Number(wo.scrapedQuantity ?? 0)}
                  </TableCell>
                  <TableCell className="num">
                    {Number(wo.wipAmount ?? 0)}
                  </TableCell>
                  <TableCell>
                    {wo.lines.length === 0 ? (
                      '—'
                    ) : (
                      <span className="mono text-xs">
                        {wo.lines
                          .map(
                            (line) =>
                              `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} ${line.issuedQuantity}/${line.requiredQuantity}`,
                          )
                          .join(' · ')}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {(wo.operations ?? []).length === 0 ? (
                      '—'
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm">
                          {t('manufacturing.workOrder.opsSummary', {
                            done:
                              (wo.operations ?? []).length - pendingOps,
                            total: (wo.operations ?? []).length,
                          })}
                        </span>
                        {pendingOps > 0 ? (
                          <span className="text-muted-foreground text-xs">
                            {t('manufacturing.workOrder.opsPendingShort', {
                              pending: pendingOps,
                            })}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {wo.status === WorkOrderStatus.DRAFT ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={listBusyId === `submit-${wo.id}`}
                            onClick={() => onSubmit(wo.id)}
                          >
                            {t('inventory.transfer.submitApproval')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={listBusyId === `cancel-${wo.id}`}
                            onClick={() =>
                              onRequestConfirm({
                                id: wo.id,
                                action: 'cancel',
                              })
                            }
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={listBusyId === `delete-${wo.id}`}
                            onClick={() =>
                              onRequestConfirm({
                                id: wo.id,
                                action: 'delete',
                              })
                            }
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : null}
                      {wo.status === WorkOrderStatus.PENDING_APPROVAL ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={listBusyId === `cancel-${wo.id}`}
                          onClick={() =>
                            onRequestConfirm({
                              id: wo.id,
                              action: 'cancel',
                            })
                          }
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canIssue ||
                      (wo.operations ?? []).length > 0 ||
                      wo.status === WorkOrderStatus.RELEASED ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => onManage(wo.id)}
                        >
                          {t('manufacturing.workOrder.openManage')}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Pager
        page={workOrdersPage}
        totalPages={workOrdersMeta?.totalPages ?? 1}
        total={workOrdersMeta?.total ?? workOrders.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />
    </div>
  );
}
