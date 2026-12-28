'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
import { SubcontractOrderStatus } from '@silky/common';
import {
  Button,
  Field,
  FieldLabel,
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
  SubcontractOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { subcontractOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export type SubcontractConfirmAction = 'cancel' | 'delete';

type SubcontractCreateListPanelProps = {
  orders: SubcontractOrderDto[];
  page: number;
  meta: PageMeta | null;
  pageBusy: boolean;
  listBusyId: string | null;
  loading: boolean;
  itemMap: Map<string, ItemDto>;
  vendorMap: Map<string, VendorDto>;
  activeBoms: BomDto[];
  vendors: VendorDto[];
  fulfillmentWarehouses: WarehouseDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
  onManage: (id: string) => void;
  onRequestConfirm: (pending: {
    id: string;
    action: SubcontractConfirmAction;
  }) => void;
  onSubmit: (id: string) => void;
};

export function SubcontractCreateListPanel({
  orders,
  page,
  meta,
  pageBusy,
  listBusyId,
  loading,
  itemMap,
  vendorMap,
  activeBoms,
  vendors,
  fulfillmentWarehouses,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
  onManage,
  onRequestConfirm,
  onSubmit,
}: SubcontractCreateListPanelProps) {
  const t = useT();
  const [bomId, setBomId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [plannedQty, setPlannedQty] = useState('1');
  const [processingPrice, setProcessingPrice] = useState('0');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  useEffect(() => {
    if (!vendorId && vendors[0]) {
      setVendorId(vendors[0].id);
    }
  }, [vendorId, vendors]);

  useEffect(() => {
    if (!warehouseId && fulfillmentWarehouses[0]) {
      setWarehouseId(fulfillmentWarehouses[0].id);
    }
  }, [fulfillmentWarehouses, warehouseId]);

  async function onCreate(event: SubmitEvent) {
    event.preventDefault();
    setCreateBusy(true);
    onError(null);
    onMessage(null);
    try {
      const created = await subcontractOrderApi.create({
        bomId,
        vendorId,
        warehouseId,
        plannedQuantity: Number(plannedQty),
        processingUnitPrice: Number(processingPrice),
        notes: notes.trim() || undefined,
        dueDate: dueDate.trim() || undefined,
      });
      onMessage(
        t('manufacturing.subcontract.created', { number: created.number }),
      );
      setBomId('');
      setPlannedQty('1');
      setProcessingPrice('0');
      setNotes('');
      setDueDate('');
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
        <h2>{t('manufacturing.subcontract.title')}</h2>
      </div>
      <p className="lede mb-4">{t('manufacturing.subcontract.lede')}</p>

      <form className="form-grid mb-4" onSubmit={onCreate}>
        <Field>
          <FieldLabel>{t('manufacturing.bom.title')}</FieldLabel>
          <NativeSelect
            className="w-full"
            value={bomId}
            onChange={(e) => setBomId(e.target.value)}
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
        </Field>
        <Field>
          <FieldLabel>{t('purchase.vendors.title')}</FieldLabel>
          <NativeSelect
            className="w-full"
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
            required
          >
            <NativeSelectOption value="">
              {t('manufacturing.mrp.selectVendor')}
            </NativeSelectOption>
            {vendors.map((vendor) => (
              <NativeSelectOption key={vendor.id} value={vendor.id}>
                {vendor.code} · {vendor.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel>{t('inventory.warehouse')}</FieldLabel>
          <NativeSelect
            className="w-full"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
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
        </Field>
        <Field>
          <FieldLabel>{t('manufacturing.subcontract.plannedQty')}</FieldLabel>
          <Input
            type="number"
            min="0.0001"
            step="any"
            value={plannedQty}
            onChange={(e) => setPlannedQty(e.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel>
            {t('manufacturing.subcontract.processingPrice')}
          </FieldLabel>
          <Input
            type="number"
            min="0"
            step="any"
            value={processingPrice}
            onChange={(e) => setProcessingPrice(e.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel>{t('manufacturing.workOrder.dueDate')}</FieldLabel>
          <Input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel>{t('common.notes')}</FieldLabel>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={200}
          />
        </Field>
        <div className="form-actions">
          <Button type="submit" disabled={createBusy}>
            {t('manufacturing.subcontract.create')}
          </Button>
        </div>
      </form>

      {(pageBusy || loading) && orders.length === 0 ? (
        <TableSkeleton rows={5} />
      ) : orders.length === 0 ? (
        <p className="status-msg">{t('manufacturing.subcontract.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('manufacturing.subcontract.colNumber')}</TableHead>
              <TableHead>{t('purchase.vendors.title')}</TableHead>
              <TableHead>{t('manufacturing.finished')}</TableHead>
              <TableHead className="num">
                {t('manufacturing.subcontract.plannedQty')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.subcontract.completedQty')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.subcontract.processingPrice')}
              </TableHead>
              <TableHead className="num">
                {t('manufacturing.subcontract.wip')}
              </TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('manufacturing.subcontract.linkedPo')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((row) => {
              const canIssue =
                row.status === SubcontractOrderStatus.RELEASED ||
                row.status === SubcontractOrderStatus.IN_PROGRESS;
              const canSubmit = row.status === SubcontractOrderStatus.DRAFT;
              const canCancel =
                row.status === SubcontractOrderStatus.DRAFT ||
                row.status === SubcontractOrderStatus.PENDING_APPROVAL ||
                row.status === SubcontractOrderStatus.RELEASED ||
                (row.status === SubcontractOrderStatus.IN_PROGRESS &&
                  Number(row.completedQuantity) <= 1e-9);
              const canDelete = row.status === SubcontractOrderStatus.DRAFT;
              return (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.number}</TableCell>
                  <TableCell>
                    {vendorMap.get(row.vendorId)?.code ??
                      row.vendorId.slice(0, 8)}
                  </TableCell>
                  <TableCell className="mono">
                    {itemMap.get(row.itemId)?.sku ?? row.itemId.slice(0, 8)}
                  </TableCell>
                  <TableCell className="num">{row.plannedQuantity}</TableCell>
                  <TableCell className="num">{row.completedQuantity}</TableCell>
                  <TableCell className="num">
                    {row.processingUnitPrice}
                  </TableCell>
                  <TableCell className="num">{row.wipAmount}</TableCell>
                  <TableCell>
                    <StatusBadge status={row.status} />
                  </TableCell>
                  <TableCell className="mono">
                    {row.purchaseOrderId
                      ? row.purchaseOrderId.slice(0, 8)
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="form-actions flex-wrap">
                      {canSubmit ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={listBusyId === `submit-${row.id}`}
                          onClick={() => onSubmit(row.id)}
                        >
                          {t('common.submit')}
                        </Button>
                      ) : null}
                      {canIssue ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => onManage(row.id)}
                        >
                          {t('manufacturing.subcontract.openManage')}
                        </Button>
                      ) : null}
                      {canCancel ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={listBusyId === `cancel-${row.id}`}
                          onClick={() =>
                            onRequestConfirm({
                              id: row.id,
                              action: 'cancel',
                            })
                          }
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={listBusyId === `delete-${row.id}`}
                          onClick={() =>
                            onRequestConfirm({
                              id: row.id,
                              action: 'delete',
                            })
                          }
                        >
                          {t('common.delete')}
                        </Button>
                      ) : null}
                    </div>
                    {row.lines.length > 0 ? (
                      <div className="status-msg mt-2">
                        {row.lines
                          .map((line) => {
                            const sku =
                              itemMap.get(line.componentItemId)?.sku ??
                              line.componentItemId.slice(0, 8);
                            return `${sku} ${line.issuedQuantity}/${line.requiredQuantity}`;
                          })
                          .join(' · ')}
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager
        page={page}
        totalPages={meta?.totalPages ?? 1}
        total={meta?.total ?? orders.length}
        busy={pageBusy}
        onChange={(next) => onLoadPage(next)}
      />
    </div>
  );
}
