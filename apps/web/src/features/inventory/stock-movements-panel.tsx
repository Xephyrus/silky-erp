'use client';

import { useMemo } from 'react';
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
  ItemDto,
  PageMeta,
  StockMovementDto,
  WarehouseDto,
} from '@silky/contracts';
import { useT } from '../i18n/locale-provider';

const MOVEMENT_TYPES = ['INBOUND', 'OUTBOUND', 'ADJUSTMENT', 'TRANSFER'] as const;
export type MovementTypeFilter = (typeof MOVEMENT_TYPES)[number] | '';

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

type StockMovementsPanelProps = {
  items: ItemDto[];
  warehouses: WarehouseDto[];
  movements: StockMovementDto[];
  movementMeta: PageMeta | null;
  movementPage: number;
  movementsLoading: boolean;
  filterItemId: string;
  filterWarehouseId: string;
  filterType: MovementTypeFilter;
  filterFrom: string;
  filterTo: string;
  onFilterItemIdChange: (itemId: string) => void;
  onFilterWarehouseIdChange: (warehouseId: string) => void;
  onFilterTypeChange: (type: MovementTypeFilter) => void;
  onFilterFromChange: (from: string) => void;
  onFilterToChange: (to: string) => void;
  onMovementPageChange: (page: number) => void;
};

export function StockMovementsPanel({
  items,
  warehouses,
  movements,
  movementMeta,
  movementPage,
  movementsLoading,
  filterItemId,
  filterWarehouseId,
  filterType,
  filterFrom,
  filterTo,
  onFilterItemIdChange,
  onFilterWarehouseIdChange,
  onFilterTypeChange,
  onFilterFromChange,
  onFilterToChange,
  onMovementPageChange,
}: StockMovementsPanelProps) {
  const t = useT();

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );

  return (
    <div className="panel">
      <h2>{t('inventory.movements.title')}</h2>
      <p className="status-msg mt-0">{t('inventory.movements.lede')}</p>
      <div className="form-grid mb-3">
        <label>
          {t('inventory.item')}
          <NativeSelect
            name="filterItemId"
            className="w-full"
            value={filterItemId}
            onChange={(e) => onFilterItemIdChange(e.target.value)}
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {items.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.sku} · {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.warehouse')}
          <NativeSelect
            name="filterWarehouseId"
            className="w-full"
            value={filterWarehouseId}
            onChange={(e) => onFilterWarehouseIdChange(e.target.value)}
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {warehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('common.type')}
          <NativeSelect
            name="filterType"
            className="w-full"
            value={filterType}
            onChange={(e) =>
              onFilterTypeChange(e.target.value as MovementTypeFilter)
            }
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {MOVEMENT_TYPES.map((type) => (
              <NativeSelectOption key={type} value={type}>
                {type}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('common.from')}
          <Input
            name="filterFrom"
            type="date"
            value={filterFrom}
            onChange={(e) => onFilterFromChange(e.target.value)}
          />
        </label>
        <label>
          {t('common.to')}
          <Input
            name="filterTo"
            type="date"
            value={filterTo}
            onChange={(e) => onFilterToChange(e.target.value)}
          />
        </label>
      </div>
      {movements.length === 0 ? (
        <p className="status-msg">{t('inventory.movements.empty')}</p>
      ) : (
        <Table className={movementsLoading ? 'table table-busy' : 'table'}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.time')}</TableHead>
              <TableHead>{t('common.type')}</TableHead>
              <TableHead>{t('inventory.item')}</TableHead>
              <TableHead>{t('inventory.warehouse')}</TableHead>
              <TableHead className="num">{t('inventory.quantity')}</TableHead>
              <TableHead>{t('inventory.reference')}</TableHead>
              <TableHead>{t('inventory.reason')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {movements.map((row) => {
              const item = itemMap.get(row.itemId);
              const warehouse = warehouseMap.get(row.warehouseId);
              const refLabel = row.referenceType
                ? `${row.referenceType}:${shortId(row.referenceId)}`
                : '—';
              return (
                <TableRow key={row.id}>
                  <TableCell className="mono">
                    {new Date(row.occurredAt).toLocaleString()}
                  </TableCell>
                  <TableCell className="mono">{row.type}</TableCell>
                  <TableCell>
                    {item ? (
                      <>
                        <span className="mono">{item.sku}</span> · {item.name}
                      </>
                    ) : (
                      <span className="mono">{shortId(row.itemId)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {warehouse ? (
                      <>
                        <span className="mono">{warehouse.code}</span> ·{' '}
                        {warehouse.name}
                      </>
                    ) : (
                      <span className="mono">{shortId(row.warehouseId)}</span>
                    )}
                  </TableCell>
                  <TableCell className="num">{row.quantity}</TableCell>
                  <TableCell className="mono">{refLabel}</TableCell>
                  <TableCell>
                    {row.reason?.trim() ? row.reason : '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {movementMeta ? (
        <div className="form-actions mt-3 items-center">
          <span className="status-msg">
            {t('common.pageStatus', {
              page: movementMeta.page,
              totalPages: movementMeta.totalPages,
              total: movementMeta.total,
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={movementPage <= 1 || movementsLoading}
            onClick={() => onMovementPageChange(Math.max(1, movementPage - 1))}
          >
            {t('common.prevPage')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={
              movementPage >= movementMeta.totalPages || movementsLoading
            }
            onClick={() => onMovementPageChange(movementPage + 1)}
          >
            {t('common.nextPage')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
