'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  QualityInspectionSourceType,
  QualityInspectionStatus,
} from '@silky/common';
import {
  Button,
  Field,
  FieldLabel,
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
  QualityInspectionDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const QI_STATUSES = Object.values(QualityInspectionStatus);
const QI_SOURCES = Object.values(QualityInspectionSourceType);

export function InventoryQualitySection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [rows, setRows] = useState<QualityInspectionDto[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>(
    QualityInspectionStatus.PENDING,
  );
  const [sourceFilter, setSourceFilter] = useState('');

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
        const result = await inventoryApi.listQualityInspections({
          page: nextPage,
          pageSize: 20,
          status: statusFilter
            ? (statusFilter as QualityInspectionStatus)
            : undefined,
          sourceType: sourceFilter
            ? (sourceFilter as QualityInspectionSourceType)
            : undefined,
        });
        setRows(result.items);
        setMeta(result.meta);
        setPage(result.meta.page);
      } finally {
        setPageBusy(false);
      }
    },
    [sourceFilter, statusFilter],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemPage, whPage, qiPage] = await Promise.all([
        inventoryApi.listItems({ page: 1, pageSize: 100 }),
        inventoryApi.listWarehouses({ page: 1, pageSize: 100 }),
        inventoryApi.listQualityInspections({
          page,
          pageSize: 20,
          status: statusFilter
            ? (statusFilter as QualityInspectionStatus)
            : undefined,
          sourceType: sourceFilter
            ? (sourceFilter as QualityInspectionSourceType)
            : undefined,
        }),
      ]);
      setItems(itemPage.items);
      setWarehouses(whPage.items);
      setRows(qiPage.items);
      setMeta(qiPage.meta);
      setPage(qiPage.meta.page);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [page, sourceFilter, statusFilter, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function decide(
    row: QualityInspectionDto,
    action: 'pass' | 'fail',
  ) {
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const updated =
        action === 'pass'
          ? await inventoryApi.passQualityInspection(row.id, {})
          : await inventoryApi.failQualityInspection(row.id, {});
      setMessage(
        t(
          action === 'pass'
            ? 'inventory.quality.passed'
            : 'inventory.quality.failed',
          { number: updated.number },
        ),
      );
      await loadPage(page);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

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
          <h2>{t('inventory.quality.title')}</h2>
        </div>
        <p className="lede mb-4">{t('inventory.quality.lede')}</p>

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
              <NativeSelectOption value="">
                {t('common.all')}
              </NativeSelectOption>
              {QI_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('inventory.quality.sourceType')}</FieldLabel>
            <NativeSelect
              className="w-full"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setPage(1);
              }}
            >
              <NativeSelectOption value="">
                {t('common.all')}
              </NativeSelectOption>
              {QI_SOURCES.map((source) => (
                <NativeSelectOption key={source} value={source}>
                  {t(`inventory.quality.source.${source}`)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </form>

        <div className="table-wrap">
          {pageBusy || loading ? <TableSkeleton rows={6} /> : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.quality.colNumber')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.sku')}</TableHead>
                <TableHead>{t('inventory.warehouses.title')}</TableHead>
                <TableHead className="num">{t('inventory.quantity')}</TableHead>
                <TableHead>{t('inventory.quality.sourceType')}</TableHead>
                <TableHead>{t('inventory.serial.codesLabel')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8}>
                    {t('inventory.quality.empty')}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const pending =
                    row.status === QualityInspectionStatus.PENDING;
                  const serials = row.serialNumbers ?? [];
                  return (
                    <TableRow key={row.id}>
                      <TableCell>{row.number}</TableCell>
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
                      <TableCell className="num">{row.quantity}</TableCell>
                      <TableCell>
                        {t(`inventory.quality.source.${row.sourceType}`)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {serials.length > 0 ? serials.join(', ') : '—'}
                      </TableCell>
                      <TableCell>
                        {pending ? (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyId === row.id}
                              onClick={() => void decide(row, 'pass')}
                            >
                              {t('inventory.quality.pass')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={busyId === row.id}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    serials.length > 0
                                      ? t('inventory.quality.confirmFailSerial', {
                                          codes: serials.join(', '),
                                        })
                                      : t('inventory.quality.confirmFail'),
                                  )
                                ) {
                                  return;
                                }
                                void decide(row, 'fail');
                              }}
                            >
                              {t('inventory.quality.fail')}
                            </Button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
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
