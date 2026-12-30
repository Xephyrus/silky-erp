'use client';

import { useState } from 'react';
import { SubcontractOrderStatus } from '@silky/common';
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
  Textarea,
} from '@silky/ui';
import type { ItemDto, SubcontractOrderDto, VendorDto } from '@silky/contracts';
import { StatusBadge } from '../../components/status-badge';
import { subcontractOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

type SubcontractManagePanelProps = {
  order: SubcontractOrderDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemMap: Map<string, ItemDto>;
  vendorMap: Map<string, VendorDto>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function SubcontractManagePanel({
  order,
  open,
  onOpenChange,
  itemMap,
  vendorMap,
  onRefresh,
  onMessage,
  onError,
}: SubcontractManagePanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiveQtyById, setReceiveQtyById] = useState<Record<string, string>>({});
  const [receiveSerialsById, setReceiveSerialsById] = useState<Record<string, string>>({});
  const [unreceiveQtyById, setUnreceiveQtyById] = useState<Record<string, string>>({});
  const [unreceiveSerialsById, setUnreceiveSerialsById] = useState<Record<string, string>>({});
  /** Per subcontract line id → serial codes text for issue. */
  const [issueSerialsByLineId, setIssueSerialsByLineId] = useState<Record<string, string>>({});
  /** Per subcontract line id → serial codes text for unissue. */
  const [unissueSerialsByLineId, setUnissueSerialsByLineId] = useState<Record<string, string>>({});
  const [backflushById, setBackflushById] = useState<Record<string, boolean>>({});

  async function runAction(
    id: string,
    action: () => Promise<SubcontractOrderDto>,
    successKey: 'issued' | 'unissued' | 'received' | 'unreceived',
  ) {
    setBusyId(id);
    onError(null);
    onMessage(null);
    try {
      const updated = await action();
      onMessage(
        t(`manufacturing.subcontract.${successKey}`, {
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

  async function onIssueRemaining(row: SubcontractOrderDto) {
    const lines: Array<{
      subcontractOrderLineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of row.lines) {
      const remaining = round4(line.requiredQuantity - line.issuedQuantity);
      if (!(remaining > 1e-9)) continue;
      const item = itemMap.get(line.componentItemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(issueSerialsByLineId[line.id]);
        if (serialNumbers.length !== remaining) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: remaining,
          serialNumbers,
        });
      } else {
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: remaining,
        });
      }
    }
    if (lines.length === 0) {
      onError(t('manufacturing.subcontract.noIssuable'));
      return;
    }
    await runAction(row.id, () => subcontractOrderApi.issue(row.id, { lines }), 'issued');
    setIssueSerialsByLineId((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        delete next[line.subcontractOrderLineId];
      }
      return next;
    });
  }

  async function onUnissueIssued(row: SubcontractOrderDto) {
    if (Number(row.completedQuantity) > 1e-9) {
      onError(t('manufacturing.subcontract.cannotUnissueAfterReceive'));
      return;
    }
    const lines: Array<{
      subcontractOrderLineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of row.lines) {
      const issued = round4(line.issuedQuantity);
      if (!(issued > 1e-9)) continue;
      const item = itemMap.get(line.componentItemId);
      if (item?.serialTracked) {
        const serialNumbers = parseSerialCodesInput(unissueSerialsByLineId[line.id]);
        if (serialNumbers.length !== issued) {
          onError(t('inventory.serial.codesRequired'));
          return;
        }
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: issued,
          serialNumbers,
        });
      } else {
        lines.push({
          subcontractOrderLineId: line.id,
          quantity: issued,
        });
      }
    }
    if (lines.length === 0) {
      onError(t('manufacturing.subcontract.noUnissuable'));
      return;
    }
    await runAction(row.id, () => subcontractOrderApi.unissue(row.id, { lines }), 'unissued');
    setUnissueSerialsByLineId((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        delete next[line.subcontractOrderLineId];
      }
      return next;
    });
  }

  async function onReceive(row: SubcontractOrderDto) {
    const raw = receiveQtyById[row.id] ?? '';
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty <= 0) {
      onError(t('manufacturing.subcontract.receiveQtyRequired'));
      return;
    }
    const backflush = backflushById[row.id] === true;
    const fgItem = itemMap.get(row.itemId);
    let serialNumbers: string[] | undefined;
    if (fgItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(receiveSerialsById[row.id]);
      if (serialNumbers.length !== qty) {
        onError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    await runAction(
      row.id,
      () =>
        subcontractOrderApi.receive(row.id, {
          quantity: qty,
          backflush,
          ...(serialNumbers ? { serialNumbers } : {}),
        }),
      'received',
    );
    setReceiveQtyById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setReceiveSerialsById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setBackflushById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
  }

  async function onUnreceive(row: SubcontractOrderDto) {
    const raw = unreceiveQtyById[row.id] ?? '';
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty <= 0) {
      onError(t('manufacturing.subcontract.unreceiveQtyRequired'));
      return;
    }
    const fgItem = itemMap.get(row.itemId);
    let serialNumbers: string[] | undefined;
    if (fgItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(unreceiveSerialsById[row.id]);
      if (serialNumbers.length !== qty) {
        onError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    await runAction(
      row.id,
      () =>
        subcontractOrderApi.unreceive(row.id, {
          quantity: qty,
          ...(serialNumbers ? { serialNumbers } : {}),
        }),
      'unreceived',
    );
    setUnreceiveQtyById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setUnreceiveSerialsById((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
  }

  return (
    <Dialog mask="form" open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" showCloseButton>
        {order
          ? (() => {
              const canIssue =
                order.status === SubcontractOrderStatus.RELEASED ||
                order.status === SubcontractOrderStatus.IN_PROGRESS;
              const canReceive = canIssue;
              const canUnreceive =
                (order.status === SubcontractOrderStatus.IN_PROGRESS ||
                  order.status === SubcontractOrderStatus.COMPLETED) &&
                Number(order.completedQuantity) > 1e-9;
              const completedQty =
                Math.round(Number(order.completedQuantity) * 10000) / 10000;
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {t('manufacturing.subcontract.manageTitle', {
                        number: order.number,
                      })}
                    </DialogTitle>
                    <DialogDescription>
                      {vendorMap.get(order.vendorId)?.code ?? order.vendorId.slice(0, 8)}
                      {' · '}
                      {itemMap.get(order.itemId)?.sku ?? order.itemId.slice(0, 8)}
                      {' · '}
                      <StatusBadge status={order.status} />
                    </DialogDescription>
                  </DialogHeader>

                  <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
                    <section className="flex flex-col gap-3">
                      <h3 className="m-0 text-sm font-medium">
                        {t('manufacturing.subcontract.manageActions')}
                      </h3>
                      {order.lines.length > 0 ? (
                        <p className="status-msg m-0">
                          {order.lines
                            .map((line) => {
                              const sku =
                                itemMap.get(line.componentItemId)?.sku ??
                                line.componentItemId.slice(0, 8);
                              return `${sku} ${line.issuedQuantity}/${line.requiredQuantity}`;
                            })
                            .join(' · ')}
                        </p>
                      ) : null}
                      {canIssue ? (
                        <div className="flex flex-col gap-2">
                          {order.lines
                            .filter((line) => {
                              const rem = round4(line.requiredQuantity - line.issuedQuantity);
                              return (
                                rem > 1e-9 &&
                                itemMap.get(line.componentItemId)?.serialTracked === true
                              );
                            })
                            .map((line) => (
                              <Textarea
                                key={`sco-issue-sn-${line.id}`}
                                name={`sco-issue-serials-${line.id}`}
                                className="min-h-14 w-full font-mono text-xs"
                                value={issueSerialsByLineId[line.id] ?? ''}
                                onChange={(e) =>
                                  setIssueSerialsByLineId((prev) => ({
                                    ...prev,
                                    [line.id]: e.target.value,
                                  }))
                                }
                                placeholder={`${t('inventory.serial.codesPlaceholder')} (${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId})`}
                              />
                            ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="w-fit"
                            disabled={busyId === order.id}
                            onClick={() => void onIssueRemaining(order)}
                          >
                            {t('manufacturing.subcontract.issueRemaining')}
                          </Button>
                          {Number(order.completedQuantity) <= 1e-9 &&
                          order.lines.some((line) => Number(line.issuedQuantity) > 1e-9) ? (
                            <>
                              {order.lines
                                .filter(
                                  (line) =>
                                    Number(line.issuedQuantity) > 1e-9 &&
                                    itemMap.get(line.componentItemId)?.serialTracked === true,
                                )
                                .map((line) => (
                                  <Textarea
                                    key={`sco-unissue-sn-${line.id}`}
                                    name={`sco-unissue-serials-${line.id}`}
                                    className="min-h-14 w-full font-mono text-xs"
                                    value={unissueSerialsByLineId[line.id] ?? ''}
                                    onChange={(e) =>
                                      setUnissueSerialsByLineId((prev) => ({
                                        ...prev,
                                        [line.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={`${t('inventory.serial.codesPlaceholder')} (${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId})`}
                                  />
                                ))}
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="w-fit"
                                disabled={busyId === order.id}
                                onClick={() => void onUnissueIssued(order)}
                              >
                                {t('manufacturing.subcontract.unissueIssued')}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                      {canReceive ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={t('manufacturing.subcontract.receiveQty')}
                              value={receiveQtyById[order.id] ?? ''}
                              onChange={(e) =>
                                setReceiveQtyById((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyId === order.id}
                              onClick={() => void onReceive(order)}
                            >
                              {t('manufacturing.subcontract.receive')}
                            </Button>
                          </div>
                          {itemMap.get(order.itemId)?.serialTracked ? (
                            <Textarea
                              name={`sco-receive-serials-${order.id}`}
                              className="min-h-14 w-full font-mono text-xs"
                              value={receiveSerialsById[order.id] ?? ''}
                              onChange={(e) =>
                                setReceiveSerialsById((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              placeholder={t('inventory.serial.codesPlaceholder')}
                            />
                          ) : null}
                          <Field orientation="horizontal" className="w-auto items-center gap-2">
                            <Checkbox
                              id={`sco-backflush-${order.id}`}
                              checked={backflushById[order.id] === true}
                              onCheckedChange={(checked) =>
                                setBackflushById((prev) => ({
                                  ...prev,
                                  [order.id]: checked === true,
                                }))
                              }
                            />
                            <FieldLabel htmlFor={`sco-backflush-${order.id}`}>
                              {t('manufacturing.subcontract.backflush')}
                            </FieldLabel>
                          </Field>
                        </div>
                      ) : null}
                      {canUnreceive ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-end gap-2">
                            <Input
                              className="w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`<=${completedQty}`}
                              value={unreceiveQtyById[order.id] ?? ''}
                              onChange={(e) =>
                                setUnreceiveQtyById((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={busyId === order.id}
                              onClick={() => void onUnreceive(order)}
                            >
                              {t('manufacturing.subcontract.unreceive')}
                            </Button>
                          </div>
                          {itemMap.get(order.itemId)?.serialTracked ? (
                            <Textarea
                              name={`sco-unreceive-serials-${order.id}`}
                              className="min-h-14 w-full font-mono text-xs"
                              value={unreceiveSerialsById[order.id] ?? ''}
                              onChange={(e) =>
                                setUnreceiveSerialsById((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              placeholder={t('inventory.serial.codesPlaceholder')}
                            />
                          ) : null}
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
