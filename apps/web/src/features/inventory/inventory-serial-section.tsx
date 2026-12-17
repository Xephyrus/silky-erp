'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { SerialNumberStatus } from '@silky/common';
import {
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
  ItemDto,
  PageMeta,
  SerialNumberDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const SN_STATUSES = Object.values(SerialNumberStatus);

export function InventorySerialSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [rows, setRows] = useState<SerialNumberDto[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [itemFilter, setItemFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [codeFilter, setCodeFilter] = useState('');

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((wh) => [wh.id, wh])),
    [warehouses],
  );

  const loadPage = useCallback(
    async (nextPage: number) => {
      setPageBusy(true);
      try {
        const result = await inventoryApi.listSerialNumbers({
          page: nextPage,
          pageSize: 20,
          status: statusFilter
            ? (statusFilter as SerialNumberStatus)
            : undefined,
          itemId: itemFilter || undefined,
          warehouseId: warehouseFilter || undefined,
          code: codeFilter.trim() || undefined,
        });
        setRows(result.items);
        setMeta(result.meta);
        setPage(result.meta.page);
      } finally {
        setPageBusy(false);
      }
    },
    [codeFilter, itemFilter, statusFilter, warehouseFilter],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemPage, whPage, snPage] = await Promise.all([
        inventoryApi.listItems({ page: 1, pageSize: 100 }),
        inventoryApi.listWarehouses({ page: 1, pageSize: 100 }),
        inventoryApi.listSerialNumbers({
          page,
          pageSize: 20,
          status: statusFilter
            ? (statusFilter as SerialNumberStatus)
            : undefined,
          itemId: itemFilter || undefined,
          warehouseId: warehouseFilter || undefined,
          code: codeFilter.trim() || undefined,
        }),
      ]);
      setItems(itemPage.items);
      setWarehouses(whPage.items);
      setRows(snPage.items);
      setMeta(snPage.meta);
      setPage(snPage.meta.page);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [codeFilter, itemFilter, page, statusFilter, t, warehouseFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!hasLoaded && loading) {
    return (
      <>
        <StatusBanner
          error={error}
          message={message}
          loading={t('inventory.loading')}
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
      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('inventory.serial.title')}</h2>
        </div>
        <p className="lede mb-4">{t('inventory.serial.lede')}</p>

        <form className="form-grid mb-4">
          <Field>
            <FieldLabel>{t('common.status')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {SN_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('inventory.item')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={itemFilter}
              onChange={(e) => {
                setItemFilter(e.target.value);
                setPage(1);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('inventory.warehouse')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={warehouseFilter}
              onChange={(e) => {
                setWarehouseFilter(e.target.value);
                setPage(1);
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {warehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('inventory.serial.code')}</FieldLabel>
            <Input
              value={codeFilter}
              onChange={(e) => {
                setCodeFilter(e.target.value);
                setPage(1);
              }}
              placeholder={t('inventory.serial.codeFilterPlaceholder')}
            />
          </Field>
        </form>

        <div className="table-wrap">
          {pageBusy || loading ? <TableSkeleton rows={6} /> : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.serial.code')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.sku')}</TableHead>
                <TableHead>{t('inventory.warehouses.title')}</TableHead>
                <TableHead>{t('inventory.lot')}</TableHead>
                <TableHead>{t('inventory.serial.inboundSource')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6}>
                    {t('inventory.serial.empty')}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.code}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      {itemMap.get(row.itemId)?.sku ?? row.itemId}
                    </TableCell>
                    <TableCell>
                      {warehouseMap.get(row.warehouseId)?.code ??
                        row.warehouseId}
                    </TableCell>
                    <TableCell className="mono">
                      {row.lotCode || '—'}
                    </TableCell>
                    <TableCell>
                      {t(`inventory.serial.source.${row.inboundSourceType}`)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        {meta ? (
          <Pager
            page={meta.page}
            totalPages={meta.totalPages}
            total={meta.total}
            busy={pageBusy}
            onChange={(next) => void loadPage(next)}
          />
        ) : null}
      </div>
    </>
  );
}
