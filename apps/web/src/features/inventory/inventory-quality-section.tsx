'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { QualityInspectionSourceType, QualityInspectionStatus } from '@silky/common';
import {
  Button,
  Checkbox,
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
import type { ItemDto, PageMeta, QualityInspectionDto, WarehouseDto } from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from './serial-codes';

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
  const [statusFilter, setStatusFilter] = useState<string>(QualityInspectionStatus.PENDING);
  const [sourceFilter, setSourceFilter] = useState('');
  const [decisionQtyByRow, setDecisionQtyByRow] = useState<Record<string, string>>({});
  const [decisionSerialsByRow, setDecisionSerialsByRow] = useState<Record<string, string>>({});
  const [concessionByRow, setConcessionByRow] = useState<Record<string, boolean>>({});
  const [undoQtyByRow, setUndoQtyByRow] = useState<Record<string, string>>({});
  const [undoSerialsByRow, setUndoSerialsByRow] = useState<Record<string, string>>({});

  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const warehouseMap = useMemo(() => new Map(warehouses.map((wh) => [wh.id, wh])), [warehouses]);

  const loadPage = useCallback(
    async (nextPage: number) => {
      setPageBusy(true);
      try {
        const result = await inventoryApi.listQualityInspections({
          page: nextPage,
          pageSize: 20,
          status: statusFilter ? (statusFilter as QualityInspectionStatus) : undefined,
          sourceType: sourceFilter ? (sourceFilter as QualityInspectionSourceType) : undefined,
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
          status: statusFilter ? (statusFilter as QualityInspectionStatus) : undefined,
          sourceType: sourceFilter ? (sourceFilter as QualityInspectionSourceType) : undefined,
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

  function clearDecisionDraft(rowId: string) {
    setDecisionQtyByRow((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setDecisionSerialsByRow((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setConcessionByRow((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setUndoQtyByRow((prev) => {
      const next = { ...prev };
      delete next[`${rowId}:pass`];
      delete next[`${rowId}:fail`];
      return next;
    });
    setUndoSerialsByRow((prev) => {
      const next = { ...prev };
      delete next[`${rowId}:pass`];
      delete next[`${rowId}:fail`];
      return next;
    });
  }

  async function decide(row: QualityInspectionDto, action: 'pass' | 'fail') {
    const item = itemMap.get(row.itemId);
    const pending = row.pendingQuantity;
    const quantityRaw = (decisionQtyByRow[row.id] ?? '').trim();
    const quantity = quantityRaw ? Number(quantityRaw) : pending;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(t('inventory.quality.quantityMustBePositive'));
      return;
    }
    if (quantity > pending + 1e-9) {
      setError(t('inventory.quality.quantityExceedsPending', { quantity, pending }));
      return;
    }
    if (item?.serialTracked && Math.abs(quantity - Math.round(quantity)) > 1e-9) {
      setError(t('inventory.serial.qtyMustBeInteger'));
      return;
    }
    const serialNumbers = item?.serialTracked
      ? parseSerialCodesInput(decisionSerialsByRow[row.id])
      : [];
    if (
      item?.serialTracked &&
      ((serialNumbers.length > 0 && serialNumbers.length !== quantity) ||
        (quantity < pending && serialNumbers.length !== quantity))
    ) {
      setError(t('inventory.serial.codesRequired'));
      return;
    }
    if (action === 'fail') {
      const confirmMessage =
        serialNumbers.length > 0
          ? t('inventory.quality.confirmFailSerial', { codes: serialNumbers.join(', ') })
          : t('inventory.quality.confirmFail');
      if (!window.confirm(confirmMessage)) return;
    }
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const updated =
        action === 'pass'
          ? await inventoryApi.passQualityInspection(row.id, {
              quantity,
              ...(concessionByRow[row.id] ? { concession: true } : {}),
              ...(serialNumbers.length > 0 ? { serialNumbers } : {}),
            })
          : await inventoryApi.failQualityInspection(row.id, {
              quantity,
              ...(serialNumbers.length > 0 ? { serialNumbers } : {}),
            });
      if (updated.status === QualityInspectionStatus.PENDING) {
        setMessage(
          action === 'pass'
            ? t('inventory.quality.partialPassed', {
                number: updated.number,
                accepted: updated.acceptedQuantity,
                pending: updated.pendingQuantity,
              })
            : t('inventory.quality.partialFailed', {
                number: updated.number,
                rejected: updated.rejectedQuantity,
                pending: updated.pendingQuantity,
              }),
        );
      } else if (updated.status === QualityInspectionStatus.PARTIALLY_PASSED) {
        setMessage(
          t('inventory.quality.partiallyPassed', {
            number: updated.number,
            accepted: updated.acceptedQuantity,
            rejected: updated.rejectedQuantity,
          }),
        );
      } else {
        setMessage(
          t(action === 'pass' ? 'inventory.quality.passed' : 'inventory.quality.failed', {
            number: updated.number,
          }),
        );
      }
      clearDecisionDraft(row.id);
      await loadPage(page);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function undoDecision(row: QualityInspectionDto, action: 'pass' | 'fail') {
    const item = itemMap.get(row.itemId);
    const reversible = action === 'pass' ? row.acceptedQuantity : row.rejectedQuantity;
    if (!(reversible > 1e-9)) {
      setError(
        t(action === 'pass' ? 'inventory.quality.noAcceptedToUndo' : 'inventory.quality.noRejectedToUndo'),
      );
      return;
    }
    const undoKey = `${row.id}:${action}`;
    const quantityRaw = (undoQtyByRow[undoKey] ?? '').trim();
    const quantity = quantityRaw ? Number(quantityRaw) : reversible;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(t('inventory.quality.quantityMustBePositive'));
      return;
    }
    if (quantity > reversible + 1e-9) {
      setError(
        t('inventory.quality.undoQuantityExceedsReversible', { quantity, reversible }),
      );
      return;
    }
    if (item?.serialTracked && Math.abs(quantity - Math.round(quantity)) > 1e-9) {
      setError(t('inventory.serial.qtyMustBeInteger'));
      return;
    }
    const serialNumbers = item?.serialTracked
      ? parseSerialCodesInput(undoSerialsByRow[undoKey])
      : [];
    if (item?.serialTracked && serialNumbers.length > 0 && serialNumbers.length !== quantity) {
      setError(t('inventory.serial.codesRequired'));
      return;
    }
    const confirmMessage =
      action === 'pass'
        ? serialNumbers.length > 0
          ? t('inventory.quality.confirmUndoPassSerial', { codes: serialNumbers.join(', ') })
          : t('inventory.quality.confirmUndoPass')
        : serialNumbers.length > 0
          ? t('inventory.quality.confirmUndoFailSerial', { codes: serialNumbers.join(', ') })
          : t('inventory.quality.confirmUndoFail');
    if (!window.confirm(confirmMessage)) return;

    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const updated =
        action === 'pass'
          ? await inventoryApi.undoPassQualityInspection(row.id, {
              quantity,
              ...(serialNumbers.length > 0 ? { serialNumbers } : {}),
            })
          : await inventoryApi.undoFailQualityInspection(row.id, {
              quantity,
              ...(serialNumbers.length > 0 ? { serialNumbers } : {}),
            });
      setMessage(
        t(action === 'pass' ? 'inventory.quality.undoPassed' : 'inventory.quality.undoFailed', {
          number: updated.number,
          quantity,
        }),
      );
      clearDecisionDraft(row.id);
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
        <StatusBanner error={error} message={message} loading={t('inventory.loading')} />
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
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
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
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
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
                  <TableCell colSpan={8}>{t('inventory.quality.empty')}</TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const canDecide = row.pendingQuantity > 1e-9;
                  const canUndoPass = row.acceptedQuantity > 1e-9;
                  const canUndoFail = row.rejectedQuantity > 1e-9;
                  const hasActions = canDecide || canUndoPass || canUndoFail;
                  const item = itemMap.get(row.itemId);
                  const serials =
                    canDecide && (row.pendingSerialNumbers?.length ?? 0) > 0
                      ? (row.pendingSerialNumbers ?? [])
                      : (row.serialNumbers ?? []);
                  const undoBlocks: Array<{
                    action: 'pass' | 'fail';
                    defaultQty: number;
                  }> = [];
                  if (canUndoPass) {
                    undoBlocks.push({ action: 'pass', defaultQty: row.acceptedQuantity });
                  }
                  if (canUndoFail) {
                    undoBlocks.push({ action: 'fail', defaultQty: row.rejectedQuantity });
                  }
                  return (
                    <TableRow key={row.id}>
                      <TableCell>{row.number}</TableCell>
                      <TableCell>
                        <StatusBadge status={row.status} />
                      </TableCell>
                      <TableCell>{itemMap.get(row.itemId)?.sku ?? row.itemId}</TableCell>
                      <TableCell>
                        {warehouseMap.get(row.warehouseId)?.code ?? row.warehouseId}
                      </TableCell>
                      <TableCell className="num">
                        <div>{row.quantity}</div>
                        {row.acceptedQuantity + row.rejectedQuantity > 0 ? (
                          <div className="text-muted-foreground text-xs">
                            {t('inventory.quality.accepted')} {row.acceptedQuantity} ·{' '}
                            {t('inventory.quality.rejected')} {row.rejectedQuantity}
                            {row.pendingQuantity > 0
                              ? ` · ${t('inventory.quality.pending')} ${row.pendingQuantity}`
                              : ''}
                            {row.concessionQuantity > 0
                              ? ` · ${t('inventory.quality.concession')} ${row.concessionQuantity}`
                              : ''}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>{t(`inventory.quality.source.${row.sourceType}`)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {serials.length > 0 ? serials.join(', ') : '—'}
                      </TableCell>
                      <TableCell>
                        {hasActions ? (
                          <div className="grid gap-3">
                            {canDecide ? (
                              <div className="grid gap-2">
                                <div className="flex flex-wrap items-end gap-2">
                                  <Field className="w-24">
                                    <FieldLabel>{t('inventory.quality.decisionQty')}</FieldLabel>
                                    <Input
                                      type="number"
                                      min="0"
                                      step={item?.serialTracked ? '1' : 'any'}
                                      value={
                                        decisionQtyByRow[row.id] ?? String(row.pendingQuantity)
                                      }
                                      onChange={(e) =>
                                        setDecisionQtyByRow((prev) => ({
                                          ...prev,
                                          [row.id]: e.target.value,
                                        }))
                                      }
                                      disabled={busyId === row.id}
                                    />
                                  </Field>
                                  {item?.serialTracked ? (
                                    <Field className="min-w-48">
                                      <FieldLabel>
                                        {t('inventory.quality.decisionSerials')}
                                      </FieldLabel>
                                      <Input
                                        value={decisionSerialsByRow[row.id] ?? ''}
                                        onChange={(e) =>
                                          setDecisionSerialsByRow((prev) => ({
                                            ...prev,
                                            [row.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={t(
                                          'inventory.quality.decisionSerialsPlaceholder',
                                        )}
                                        disabled={busyId === row.id}
                                      />
                                    </Field>
                                  ) : null}
                                  <label className="flex h-9 items-center gap-2 text-xs">
                                    <Checkbox
                                      checked={Boolean(concessionByRow[row.id])}
                                      onCheckedChange={(value) =>
                                        setConcessionByRow((prev) => ({
                                          ...prev,
                                          [row.id]: value === true,
                                        }))
                                      }
                                    />
                                    {t('inventory.quality.concession')}
                                  </label>
                                </div>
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
                                    onClick={() => void decide(row, 'fail')}
                                  >
                                    {t('inventory.quality.fail')}
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                            {undoBlocks.length > 0 ? (
                              <div className="grid gap-2 border-t border-border pt-2">
                                {undoBlocks.map((undo) => {
                                  const undoKey = `${row.id}:${undo.action}`;
                                  return (
                                    <div
                                      key={undo.action}
                                      className="flex flex-wrap items-end gap-2"
                                    >
                                      <Field className="w-24">
                                        <FieldLabel>{t('inventory.quality.undoQty')}</FieldLabel>
                                        <Input
                                          type="number"
                                          min="0"
                                          step={item?.serialTracked ? '1' : 'any'}
                                          value={
                                            undoQtyByRow[undoKey] ?? String(undo.defaultQty)
                                          }
                                          onChange={(e) =>
                                            setUndoQtyByRow((prev) => ({
                                              ...prev,
                                              [undoKey]: e.target.value,
                                            }))
                                          }
                                          disabled={busyId === row.id}
                                        />
                                      </Field>
                                      {item?.serialTracked ? (
                                        <Field className="min-w-48">
                                          <FieldLabel>
                                            {t('inventory.quality.undoSerials')}
                                          </FieldLabel>
                                          <Input
                                            value={undoSerialsByRow[undoKey] ?? ''}
                                            onChange={(e) =>
                                              setUndoSerialsByRow((prev) => ({
                                                ...prev,
                                                [undoKey]: e.target.value,
                                              }))
                                            }
                                            placeholder={t(
                                              'inventory.quality.undoSerialsPlaceholder',
                                            )}
                                            disabled={busyId === row.id}
                                          />
                                        </Field>
                                      ) : null}
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        disabled={busyId === row.id}
                                        onClick={() => void undoDecision(row, undo.action)}
                                      >
                                        {t(
                                          undo.action === 'pass'
                                            ? 'inventory.quality.undoPass'
                                            : 'inventory.quality.undoFail',
                                        )}
                                      </Button>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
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
