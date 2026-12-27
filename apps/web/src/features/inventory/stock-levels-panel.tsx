'use client';

import { useMemo } from 'react';
import {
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
  StockLevelDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { useT } from '../i18n/locale-provider';

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

type StockLevelsPanelProps = {
  items: ItemDto[];
  warehouses: WarehouseDto[];
  binsByWarehouse: Record<string, WarehouseBinDto[]>;
  levels: StockLevelDto[];
  levelPage: number;
  levelMeta: PageMeta | null;
  levelItemId: string;
  levelWarehouseId: string;
  pageBusy: boolean;
  loading: boolean;
  onLevelItemIdChange: (itemId: string) => void;
  onLevelWarehouseIdChange: (warehouseId: string) => void;
  onLoadLevelsPage: (page: number) => void;
};

export function StockLevelsPanel({
  items,
  warehouses,
  binsByWarehouse,
  levels,
  levelPage,
  levelMeta,
  levelItemId,
  levelWarehouseId,
  pageBusy,
  loading,
  onLevelItemIdChange,
  onLevelWarehouseIdChange,
  onLoadLevelsPage,
}: StockLevelsPanelProps) {
  const t = useT();

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );
  const binMap = useMemo(() => {
    const map = new Map<string, WarehouseBinDto>();
    for (const bins of Object.values(binsByWarehouse)) {
      for (const bin of bins) map.set(bin.id, bin);
    }
    return map;
  }, [binsByWarehouse]);

  return (
    <div className="panel">
      <h2>{t('inventory.levels.title')}</h2>
      <div className="form-grid mb-3">
        <label>
          {t('inventory.item')}
          <NativeSelect
            name="levelItemId"
            className="w-full"
            value={levelItemId}
            onChange={(e) => onLevelItemIdChange(e.target.value)}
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
            name="levelWarehouseId"
            className="w-full"
            value={levelWarehouseId}
            onChange={(e) => onLevelWarehouseIdChange(e.target.value)}
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {warehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
                {warehouse.isTransit ? t('inventory.warehouse.transitSuffix') : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>
      {levels.length === 0 ? (
        <p className="status-msg">{t('inventory.levels.empty')}</p>
      ) : (
        <Table className={loading ? 'table table-busy' : 'table'}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.sku')}</TableHead>
              <TableHead>{t('inventory.item')}</TableHead>
              <TableHead>{t('inventory.warehouse')}</TableHead>
              <TableHead>{t('inventory.bin')}</TableHead>
              <TableHead>{t('inventory.lot')}</TableHead>
              <TableHead className="num">{t('inventory.onHand')}</TableHead>
              <TableHead className="num">{t('inventory.reserved')}</TableHead>
              <TableHead className="num">{t('inventory.available')}</TableHead>
              <TableHead>{t('inventory.levels.reorderHint')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {levels.map((level) => {
              const item = itemMap.get(level.itemId);
              const warehouse = warehouseMap.get(level.warehouseId);
              const bin = binMap.get(level.binId);
              const belowReorder =
                item?.reorderPoint != null &&
                level.availableQuantity < item.reorderPoint;
              return (
                <TableRow
                  key={level.id}
                  className={belowReorder ? 'text-destructive' : undefined}
                >
                  <TableCell className="mono">
                    {item?.sku ?? level.itemId.slice(0, 8)}
                  </TableCell>
                  <TableCell>{item?.name ?? '—'}</TableCell>
                  <TableCell>
                    {warehouse
                      ? `${warehouse.code} · ${warehouse.name}${warehouse.isTransit ? t('inventory.warehouse.transitSuffix') : ''}`
                      : level.warehouseId.slice(0, 8)}
                  </TableCell>
                  <TableCell className="mono">
                    {bin ? bin.code : shortId(level.binId)}
                  </TableCell>
                  <TableCell className="mono">{level.lotCode || '—'}</TableCell>
                  <TableCell className="num">{level.quantity}</TableCell>
                  <TableCell className="num">{level.reservedQuantity}</TableCell>
                  <TableCell className="num">{level.availableQuantity}</TableCell>
                  <TableCell>
                    {belowReorder
                      ? t('inventory.levels.belowReorderPoint', {
                          n: item?.reorderPoint ?? '',
                        })
                      : '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager
        page={levelPage}
        totalPages={levelMeta?.totalPages ?? 1}
        total={levelMeta?.total ?? levels.length}
        busy={pageBusy}
        onChange={onLoadLevelsPage}
      />
    </div>
  );
}
