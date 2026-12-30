'use client';

import { useState } from 'react';
import { WorkOrderOperationStatus, WorkOrderStatus } from '@silky/common';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from '@silky/ui';
import type {
  EmployeeDto,
  ItemDto,
  WarehouseDto,
  WorkOrderDto,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import { StatusBadge } from '../../components/status-badge';
import { workOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';
import type { WorkOrderConfirmAction } from './work-order-create-list-panel';

type WorkOrderManageDialogProps = {
  wo: WorkOrderDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemMap: Map<string, ItemDto>;
  warehouseMap: Map<string, WarehouseDto>;
  employees: EmployeeDto[];
  /** Shell busy id for submit/cancel/delete (shared AlertDialog). */
  listBusyId: string | null;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onRequestConfirm: (pending: { id: string; action: WorkOrderConfirmAction }) => void;
};

export function WorkOrderManageDialog({
  wo,
  open,
  onOpenChange,
  itemMap,
  warehouseMap,
  employees,
  listBusyId,
  onRefresh,
  onMessage,
  onError,
  onRequestConfirm,
}: WorkOrderManageDialogProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [completeQtyById, setCompleteQtyById] = useState<Record<string, string>>({});
  const [completeSerialsById, setCompleteSerialsById] = useState<Record<string, string>>({});
  const [uncompleteQtyById, setUncompleteQtyById] = useState<Record<string, string>>({});
  const [uncompleteSerialsById, setUncompleteSerialsById] = useState<Record<string, string>>({});
  /** Per work-order line id → serial codes text for issue. */
  const [issueSerialsByLineId, setIssueSerialsByLineId] = useState<Record<string, string>>({});
  /** Per work-order line id → serial codes text for unissue. */
  const [unissueSerialsByLineId, setUnissueSerialsByLineId] = useState<Record<string, string>>({});
  const [scrapQtyById, setScrapQtyById] = useState<Record<string, string>>({});
  const [unscrapQtyById, setUnscrapQtyById] = useState<Record<string, string>>({});
  const [backflushById, setBackflushById] = useState<Record<string, boolean>>({});
  const [scrapBackflushById, setScrapBackflushById] = useState<Record<string, boolean>>({});
  const [requireKitById, setRequireKitById] = useState<Record<string, boolean>>({});
  const [kitStatusById, setKitStatusById] = useState<Record<string, WorkOrderKitStatusDto>>({});
  const [opActualMinutesById, setOpActualMinutesById] = useState<Record<string, string>>({});
  const [opEmployeeIdById, setOpEmployeeIdById] = useState<Record<string, string>>({});

  async function runWoAction(
    id: string,
    action: 'issue' | 'unissue' | 'complete' | 'uncomplete' | 'scrap' | 'unscrap',
    actionWo?: WorkOrderDto,
  ) {
    setBusyId(`${action}-${id}`);
    onError(null);
    onMessage(null);
    try {
      if (action === 'issue') {
        if (!actionWo) throw new Error(t('manufacturing.workOrder.missing'));
        const lines: Array<{
          workOrderLineId: string;
          quantity: number;
          serialNumbers?: string[];
        }> = [];
        for (const line of actionWo.lines) {
          const quantity =
            Math.round((line.requiredQuantity - line.issuedQuantity) * 10000) / 10000;
          if (!(quantity > 0)) continue;
          const item = itemMap.get(line.componentItemId);
          if (item?.serialTracked) {
            const serialNumbers = parseSerialCodesInput(issueSerialsByLineId[line.id]);
            if (serialNumbers.length !== quantity) {
              throw new Error(t('inventory.serial.codesRequired'));
            }
            lines.push({
              workOrderLineId: line.id,
              quantity,
              serialNumbers,
            });
          } else {
            lines.push({ workOrderLineId: line.id, quantity });
          }
        }
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noIssuable'));
        }
        const updated = await workOrderApi.issue(id, {
          lines,
          requireKit: requireKitById[id] === true,
        });
        onMessage(t('manufacturing.workOrder.issued', { number: updated.number }));
        setIssueSerialsByLineId((prev) => {
          const next = { ...prev };
          for (const line of lines) {
            delete next[line.workOrderLineId];
          }
          return next;
        });
      } else if (action === 'unissue') {
        if (!actionWo) throw new Error(t('manufacturing.workOrder.missing'));
        if (
          Number(actionWo.completedQuantity) > 1e-9 ||
          Number(actionWo.scrapedQuantity ?? 0) > 1e-9
        ) {
          throw new Error(t('manufacturing.workOrder.cannotUnissueAfterComplete'));
        }
        const lines: Array<{
          workOrderLineId: string;
          quantity: number;
          serialNumbers?: string[];
        }> = [];
        for (const line of actionWo.lines) {
          const quantity = Math.round(Number(line.issuedQuantity) * 10000) / 10000;
          if (!(quantity > 0)) continue;
          const item = itemMap.get(line.componentItemId);
          if (item?.serialTracked) {
            const serialNumbers = parseSerialCodesInput(unissueSerialsByLineId[line.id]);
            if (serialNumbers.length !== quantity) {
              throw new Error(t('inventory.serial.codesRequired'));
            }
            lines.push({
              workOrderLineId: line.id,
              quantity,
              serialNumbers,
            });
          } else {
            lines.push({ workOrderLineId: line.id, quantity });
          }
        }
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noUnissuable'));
        }
        const updated = await workOrderApi.unissue(id, { lines });
        onMessage(t('manufacturing.workOrder.unissued', { number: updated.number }));
        setUnissueSerialsByLineId((prev) => {
          const next = { ...prev };
          for (const line of lines) {
            delete next[line.workOrderLineId];
          }
          return next;
        });
      } else if (action === 'complete') {
        const raw = completeQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.completeQtyRequired'));
        }
        const backflush = backflushById[id] === true;
        const completeWo = actionWo ?? wo;
        if (!completeWo) {
          throw new Error(t('manufacturing.workOrder.missing'));
        }
        const fgItem = itemMap.get(completeWo.itemId);
        let serialNumbers: string[] | undefined;
        if (fgItem?.serialTracked) {
          serialNumbers = parseSerialCodesInput(completeSerialsById[id]);
          if (serialNumbers.length !== quantity) {
            throw new Error(t('inventory.serial.codesRequired'));
          }
        }
        const updated = await workOrderApi.complete(id, {
          quantity,
          backflush,
          ...(serialNumbers ? { serialNumbers } : {}),
        });
        onMessage(
          t('manufacturing.workOrder.completed', {
            number: updated.number,
            quantity,
          }),
        );
        setCompleteQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setCompleteSerialsById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setBackflushById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'uncomplete') {
        const raw = uncompleteQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.uncompleteQtyRequired'));
        }
        const uncompleteWo = actionWo ?? wo;
        if (!uncompleteWo) {
          throw new Error(t('manufacturing.workOrder.missing'));
        }
        const fgItem = itemMap.get(uncompleteWo.itemId);
        let serialNumbers: string[] | undefined;
        if (fgItem?.serialTracked) {
          serialNumbers = parseSerialCodesInput(uncompleteSerialsById[id]);
          if (serialNumbers.length !== quantity) {
            throw new Error(t('inventory.serial.codesRequired'));
          }
        }
        const updated = await workOrderApi.uncomplete(id, {
          quantity,
          ...(serialNumbers ? { serialNumbers } : {}),
        });
        onMessage(
          t('manufacturing.workOrder.uncompleted', {
            number: updated.number,
            quantity,
          }),
        );
        setUncompleteQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setUncompleteSerialsById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'scrap') {
        const raw = scrapQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.scrapQtyRequired'));
        }
        const backflush = scrapBackflushById[id] === true;
        const updated = await workOrderApi.scrap(id, { quantity, backflush });
        onMessage(
          t('manufacturing.workOrder.scraped', {
            number: updated.number,
            quantity,
          }),
        );
        setScrapQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setScrapBackflushById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else {
        const raw = unscrapQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.unscrapQtyRequired'));
        }
        const updated = await workOrderApi.unscrap(id, { quantity });
        onMessage(
          t('manufacturing.workOrder.unscraped', {
            number: updated.number,
            quantity,
          }),
        );
        setUnscrapQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function checkKitStatus(id: string) {
    setBusyId(`kit-${id}`);
    onError(null);
    onMessage(null);
    try {
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      onMessage(
        status.ready
          ? t('manufacturing.workOrder.kitReady')
          : t('manufacturing.workOrder.kitShort', {
              count: status.lines.filter((line) => !line.ready).length,
            }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function lockKit(id: string) {
    setBusyId(`kit-lock-${id}`);
    onError(null);
    onMessage(null);
    try {
      await workOrderApi.lockKit(id);
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      onMessage(t('manufacturing.workOrder.kitLocked'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function unlockKit(id: string) {
    setBusyId(`kit-unlock-${id}`);
    onError(null);
    onMessage(null);
    try {
      await workOrderApi.unlockKit(id);
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      onMessage(t('manufacturing.workOrder.kitUnlocked'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCompleteOperation(woId: string, operationId: string, plannedMinutes: number) {
    setBusyId(`op-${operationId}`);
    onError(null);
    onMessage(null);
    try {
      const rawMinutes = opActualMinutesById[operationId];
      const actualMinutes =
        rawMinutes == null || rawMinutes.trim() === '' ? plannedMinutes : Number(rawMinutes);
      if (!Number.isFinite(actualMinutes) || actualMinutes < 0) {
        throw new Error(t('manufacturing.workOrder.actualMinutesInvalid'));
      }
      const employeeId = opEmployeeIdById[operationId]?.trim() || undefined;
      const updated = await workOrderApi.completeOperation(woId, operationId, {
        actualMinutes,
        employeeId,
      });
      onMessage(t('manufacturing.workOrder.operationDone', { number: updated.number }));
      setOpActualMinutesById((prev) => {
        const next = { ...prev };
        delete next[operationId];
        return next;
      });
      setOpEmployeeIdById((prev) => {
        const next = { ...prev };
        delete next[operationId];
        return next;
      });
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUncompleteOperation(woId: string, operationId: string) {
    setBusyId(`op-un-${operationId}`);
    onError(null);
    onMessage(null);
    try {
      const updated = await workOrderApi.uncompleteOperation(woId, operationId);
      onMessage(
        t('manufacturing.workOrder.operationUndone', {
          number: updated.number,
        }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog mask="form" open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" showCloseButton>
        {wo
          ? (() => {
              const canIssue =
                wo.status === WorkOrderStatus.RELEASED || wo.status === WorkOrderStatus.IN_PROGRESS;
              const canComplete = canIssue;
              const canScrap = canIssue;
              const canUncomplete =
                (wo.status === WorkOrderStatus.IN_PROGRESS ||
                  wo.status === WorkOrderStatus.COMPLETED) &&
                Number(wo.completedQuantity) > 1e-9;
              const canUnscrap =
                (wo.status === WorkOrderStatus.IN_PROGRESS ||
                  wo.status === WorkOrderStatus.COMPLETED) &&
                Number(wo.scrapedQuantity ?? 0) > 1e-9;
              const pendingOps = (wo.operations ?? []).filter(
                (op) => op.status === WorkOrderOperationStatus.PENDING,
              ).length;
              const remaining =
                Math.round(
                  (wo.plannedQuantity - wo.completedQuantity - Number(wo.scrapedQuantity ?? 0)) *
                    10000,
                ) / 10000;
              const completedQty =
                Math.round(Number(wo.completedQuantity) * 10000) / 10000;
              const scrapedQty =
                Math.round(Number(wo.scrapedQuantity ?? 0) * 10000) / 10000;
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {t('manufacturing.workOrder.manageTitle', {
                        number: wo.number,
                      })}
                    </DialogTitle>
                    <DialogDescription>
                      {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                      {' · '}
                      {warehouseMap.get(wo.warehouseId)?.code ?? wo.warehouseId}
                      {' · '}
                      <StatusBadge status={wo.status} />
                    </DialogDescription>
                  </DialogHeader>

                  <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
                    <section className="flex flex-col gap-3">
                      <h3 className="m-0 text-sm font-medium">
                        {t('manufacturing.workOrder.manageOps')}
                      </h3>
                      {(wo.operations ?? []).length === 0 ? (
                        <p className="status-msg">—</p>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {(wo.operations ?? []).map((op) => {
                            const empLabel = op.employeeId
                              ? employees.find((e) => e.id === op.employeeId)
                              : null;
                            const scheduleLabel = op.scheduledDate
                              ? t('manufacturing.workOrder.scheduledShort', {
                                  date:
                                    op.scheduledEndDate && op.scheduledEndDate !== op.scheduledDate
                                      ? `${op.scheduledDate}→${op.scheduledEndDate}`
                                      : op.scheduledDate,
                                })
                              : null;
                            const actualLabel =
                              op.status === WorkOrderOperationStatus.DONE &&
                              op.actualMinutes != null
                                ? t('manufacturing.workOrder.actualShort', {
                                    minutes: op.actualMinutes,
                                  })
                                : null;
                            return (
                              <div
                                key={op.id}
                                className="flex flex-col gap-2 rounded-md border border-border p-3"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">
                                    {op.sequence}:{op.name}
                                    <span className="text-muted-foreground font-normal">
                                      {' '}
                                      @{op.workCenterCode}
                                    </span>
                                  </span>
                                  <StatusBadge status={op.status} />
                                </div>
                                <p className="text-muted-foreground m-0 text-xs leading-snug">
                                  {op.plannedMinutes}m / {op.laborAmount}
                                  {scheduleLabel ? ` · ${scheduleLabel}` : null}
                                  {actualLabel ? ` · ${actualLabel}` : null}
                                  {empLabel ? ` · ${empLabel.code}` : null}
                                </p>
                                {canIssue && op.status === WorkOrderOperationStatus.PENDING ? (
                                  <div className="flex flex-wrap items-end gap-2">
                                    <Input
                                      className="w-24"
                                      type="number"
                                      min="0"
                                      step="any"
                                      placeholder={String(op.plannedMinutes)}
                                      value={opActualMinutesById[op.id] ?? ''}
                                      onChange={(e) =>
                                        setOpActualMinutesById((prev) => ({
                                          ...prev,
                                          [op.id]: e.target.value,
                                        }))
                                      }
                                      aria-label={t('manufacturing.workOrder.actualMinutes')}
                                    />
                                    <NativeSelect
                                      className="w-44"
                                      value={opEmployeeIdById[op.id] ?? ''}
                                      onChange={(e) =>
                                        setOpEmployeeIdById((prev) => ({
                                          ...prev,
                                          [op.id]: e.target.value,
                                        }))
                                      }
                                    >
                                      <NativeSelectOption value="">
                                        {t('manufacturing.workOrder.opEmployeeNone')}
                                      </NativeSelectOption>
                                      {employees.map((emp) => (
                                        <NativeSelectOption key={emp.id} value={emp.id}>
                                          {emp.code} · {emp.name}
                                        </NativeSelectOption>
                                      ))}
                                    </NativeSelect>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      disabled={busyId === `op-${op.id}`}
                                      onClick={() =>
                                        void onCompleteOperation(wo.id, op.id, op.plannedMinutes)
                                      }
                                    >
                                      {t('manufacturing.workOrder.completeOp')}
                                    </Button>
                                  </div>
                                ) : null}
                                {canIssue &&
                                op.status === WorkOrderOperationStatus.DONE &&
                                Number(wo.completedQuantity) <= 1e-9 &&
                                Number(wo.scrapedQuantity ?? 0) <= 1e-9 ? (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    className="w-fit"
                                    disabled={busyId === `op-un-${op.id}`}
                                    onClick={() => void onUncompleteOperation(wo.id, op.id)}
                                  >
                                    {t('manufacturing.workOrder.uncompleteOp')}
                                  </Button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    <section className="flex flex-col gap-3 border-t border-border pt-4">
                      <h3 className="m-0 text-sm font-medium">
                        {t('manufacturing.workOrder.manageActions')}
                      </h3>
                      {wo.status === WorkOrderStatus.RELEASED ||
                      wo.status === WorkOrderStatus.PENDING_APPROVAL ? (
                        <div className="form-actions">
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
                        </div>
                      ) : null}
                      {canIssue ? (
                        <div className="flex flex-col gap-3">
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `kit-${wo.id}`}
                              onClick={() => void checkKitStatus(wo.id)}
                            >
                              {t('manufacturing.workOrder.checkKit')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `kit-lock-${wo.id}`}
                              onClick={() => void lockKit(wo.id)}
                            >
                              {t('manufacturing.workOrder.lockKit')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `kit-unlock-${wo.id}`}
                              onClick={() => void unlockKit(wo.id)}
                            >
                              {t('manufacturing.workOrder.unlockKit')}
                            </Button>
                          </div>
                          <Field orientation="horizontal" className="w-auto items-center gap-2">
                            <Checkbox
                              id={`wo-require-kit-dialog-${wo.id}`}
                              checked={requireKitById[wo.id] === true}
                              onCheckedChange={(v) =>
                                setRequireKitById((prev) => ({
                                  ...prev,
                                  [wo.id]: v === true,
                                }))
                              }
                            />
                            <FieldLabel htmlFor={`wo-require-kit-dialog-${wo.id}`}>
                              {t('manufacturing.workOrder.requireKit')}
                            </FieldLabel>
                          </Field>
                          {wo.lines
                            .filter((line) => {
                              const rem =
                                Math.round((line.requiredQuantity - line.issuedQuantity) * 10000) /
                                10000;
                              return (
                                rem > 0 && itemMap.get(line.componentItemId)?.serialTracked === true
                              );
                            })
                            .map((line) => (
                              <Field key={`issue-sn-${line.id}`}>
                                <FieldLabel htmlFor={`wo-issue-serials-${line.id}`}>
                                  {t('inventory.serial.codesLabel')} ·{' '}
                                  {itemMap.get(line.componentItemId)?.sku ?? line.componentItemId}
                                </FieldLabel>
                                <Textarea
                                  id={`wo-issue-serials-${line.id}`}
                                  name={`issueSerials-${line.id}`}
                                  className="min-h-14 font-mono text-xs"
                                  value={issueSerialsByLineId[line.id] ?? ''}
                                  onChange={(e) =>
                                    setIssueSerialsByLineId((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={t('inventory.serial.codesPlaceholder')}
                                />
                              </Field>
                            ))}
                          <Button
                            type="button"
                            variant="secondary"
                            className="w-fit"
                            disabled={busyId === `issue-${wo.id}`}
                            onClick={() => void runWoAction(wo.id, 'issue', wo)}
                          >
                            {t('manufacturing.workOrder.issueRemaining')}
                          </Button>
                          {Number(wo.completedQuantity) <= 1e-9 &&
                          Number(wo.scrapedQuantity ?? 0) <= 1e-9 &&
                          wo.lines.some((line) => Number(line.issuedQuantity) > 1e-9) ? (
                            <div className="flex flex-col gap-2">
                              {wo.lines
                                .filter(
                                  (line) =>
                                    Number(line.issuedQuantity) > 1e-9 &&
                                    itemMap.get(line.componentItemId)?.serialTracked === true,
                                )
                                .map((line) => (
                                  <Field key={`unissue-sn-${line.id}`}>
                                    <FieldLabel htmlFor={`wo-unissue-serials-${line.id}`}>
                                      {t('manufacturing.workOrder.unissueSerials')} ·{' '}
                                      {itemMap.get(line.componentItemId)?.sku ??
                                        line.componentItemId}
                                    </FieldLabel>
                                    <Textarea
                                      id={`wo-unissue-serials-${line.id}`}
                                      name={`unissueSerials-${line.id}`}
                                      className="min-h-14 font-mono text-xs"
                                      value={unissueSerialsByLineId[line.id] ?? ''}
                                      onChange={(e) =>
                                        setUnissueSerialsByLineId((prev) => ({
                                          ...prev,
                                          [line.id]: e.target.value,
                                        }))
                                      }
                                      placeholder={t('inventory.serial.codesPlaceholder')}
                                    />
                                  </Field>
                                ))}
                              <Button
                                type="button"
                                variant="secondary"
                                className="w-fit"
                                disabled={busyId === `unissue-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'unissue', wo)}
                              >
                                {t('manufacturing.workOrder.unissueIssued')}
                              </Button>
                            </div>
                          ) : null}
                          {kitStatusById[wo.id] ? (
                            <p className="text-muted-foreground m-0 text-xs leading-snug">
                              {kitStatusById[wo.id]!.locked
                                ? `${t('manufacturing.workOrder.kitLockedBadge')} · `
                                : ''}
                              {kitStatusById[wo.id]!.ready
                                ? t('manufacturing.workOrder.kitReady')
                                : t('manufacturing.workOrder.kitShortDetail', {
                                    detail: kitStatusById[wo.id]!.lines.filter(
                                      (line) => !line.ready,
                                    )
                                      .map(
                                        (line) =>
                                          `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} −${line.shortfallQuantity}`,
                                      )
                                      .join(', '),
                                  })}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      {canComplete && remaining > 0 ? (
                        <div className="flex flex-col gap-2">
                          {pendingOps > 0 ? (
                            <span className="text-muted-foreground text-xs leading-snug">
                              {t('manufacturing.workOrder.opsMustFinish', {
                                pending: pendingOps,
                              })}
                            </span>
                          ) : null}
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${remaining}`}
                              value={completeQtyById[wo.id] ?? ''}
                              disabled={pendingOps > 0}
                              onChange={(e) =>
                                setCompleteQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              disabled={pendingOps > 0 || busyId === `complete-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'complete', wo)}
                            >
                              {t('manufacturing.workOrder.complete')}
                            </Button>
                          </div>
                          {itemMap.get(wo.itemId)?.serialTracked ? (
                            <Textarea
                              name={`completeSerials-${wo.id}`}
                              className="min-h-14 font-mono text-xs"
                              value={completeSerialsById[wo.id] ?? ''}
                              disabled={pendingOps > 0}
                              onChange={(e) =>
                                setCompleteSerialsById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                              placeholder={t('inventory.serial.codesPlaceholder')}
                            />
                          ) : null}
                          <Field orientation="horizontal" className="w-auto items-center gap-2">
                            <Checkbox
                              id={`wo-backflush-dialog-${wo.id}`}
                              checked={backflushById[wo.id] === true}
                              disabled={pendingOps > 0}
                              onCheckedChange={(checked) =>
                                setBackflushById((prev) => ({
                                  ...prev,
                                  [wo.id]: checked === true,
                                }))
                              }
                            />
                            <FieldLabel htmlFor={`wo-backflush-dialog-${wo.id}`}>
                              {t('manufacturing.workOrder.backflush')}
                            </FieldLabel>
                          </Field>
                        </div>
                      ) : null}
                      {canUncomplete ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${completedQty}`}
                              value={uncompleteQtyById[wo.id] ?? ''}
                              onChange={(e) =>
                                setUncompleteQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `uncomplete-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'uncomplete', wo)}
                            >
                              {t('manufacturing.workOrder.uncomplete')}
                            </Button>
                          </div>
                          {itemMap.get(wo.itemId)?.serialTracked ? (
                            <Textarea
                              name={`uncompleteSerials-${wo.id}`}
                              className="min-h-14 font-mono text-xs"
                              value={uncompleteSerialsById[wo.id] ?? ''}
                              onChange={(e) =>
                                setUncompleteSerialsById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                              placeholder={t('inventory.serial.codesPlaceholder')}
                            />
                          ) : null}
                        </div>
                      ) : null}
                      {canScrap && remaining > 0 ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${remaining}`}
                              value={scrapQtyById[wo.id] ?? ''}
                              onChange={(e) =>
                                setScrapQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `scrap-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'scrap')}
                            >
                              {t('manufacturing.workOrder.scrap')}
                            </Button>
                          </div>
                          <Field orientation="horizontal" className="w-auto items-center gap-2">
                            <Checkbox
                              id={`wo-scrap-backflush-${wo.id}`}
                              checked={scrapBackflushById[wo.id] === true}
                              onCheckedChange={(checked) =>
                                setScrapBackflushById((prev) => ({
                                  ...prev,
                                  [wo.id]: checked === true,
                                }))
                              }
                            />
                            <FieldLabel htmlFor={`wo-scrap-backflush-${wo.id}`}>
                              {t('manufacturing.workOrder.backflush')}
                            </FieldLabel>
                          </Field>
                        </div>
                      ) : null}
                      {canUnscrap ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${scrapedQty}`}
                              value={unscrapQtyById[wo.id] ?? ''}
                              onChange={(e) =>
                                setUnscrapQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `unscrap-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'unscrap')}
                            >
                              {t('manufacturing.workOrder.unscrap')}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </section>
                  </div>

                  <DialogFooter>
                    <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                      {t('common.close')}
                    </Button>
                  </DialogFooter>
                </>
              );
            })()
          : null}
      </DialogContent>
    </Dialog>
  );
}
