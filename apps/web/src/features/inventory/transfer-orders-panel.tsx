'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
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
  Textarea,
} from '@silky/ui';
import type { ItemDto, PageMeta, StockTransferDto, WarehouseDto } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { stockTransferOrderApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from './serial-codes';

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

type TransferOrdersPanelProps = {
  activeItems: ItemDto[];
  fulfillmentWarehouses: WarehouseDto[];
  itemMap: Map<string, ItemDto>;
  warehouseMap: Map<string, WarehouseDto>;
  transferOrders: StockTransferDto[];
  transferOrdersPage: number;
  transferOrdersMeta: PageMeta | null;
  pageBusy: boolean;
  onRefresh: () => Promise<void>;
  onLoadPage: (page: number) => void;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function TransferOrdersPanel({
  activeItems,
  fulfillmentWarehouses,
  itemMap,
  warehouseMap,
  transferOrders,
  transferOrdersPage,
  transferOrdersMeta,
  pageBusy,
  onRefresh,
  onLoadPage,
  onMessage,
  onError,
}: TransferOrdersPanelProps) {
  const t = useT();
  const [transferItemId, setTransferItemId] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferSerials, setTransferSerials] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [receiveQtyByLine, setReceiveQtyByLine] = useState<Record<string, string>>({});
  const [receiveSerialsByLine, setReceiveSerialsByLine] = useState<Record<string, string>>({});
  const [unreceiveQtyByLine, setUnreceiveQtyByLine] = useState<Record<string, string>>({});
  const [unreceiveSerialsByLine, setUnreceiveSerialsByLine] = useState<Record<string, string>>({});
  const [unissueQtyByLine, setUnissueQtyByLine] = useState<Record<string, string>>({});
  const [unissueSerialsByLine, setUnissueSerialsByLine] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setTransferItemId((value) => value || activeItems[0]?.id || '');
  }, [activeItems]);

  useEffect(() => {
    setFromWarehouseId((value) => value || fulfillmentWarehouses[0]?.id || '');
    setToWarehouseId(
      (value) => value || fulfillmentWarehouses[1]?.id || fulfillmentWarehouses[0]?.id || '',
    );
  }, [fulfillmentWarehouses]);

  async function onCreateTransferOrder(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    const quantity = Number(transferQty);
    if (!fromWarehouseId || !toWarehouseId || !transferItemId) {
      onError(t('inventory.transfer.selectWhItem'));
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      onError(t('inventory.transfer.sameWarehouseUi'));
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      onError(t('inventory.transfer.qtyInvalidUi'));
      return;
    }
    const transferItem = itemMap.get(transferItemId);
    let serialNumbers: string[] | undefined;
    if (transferItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(transferSerials);
      if (serialNumbers.length !== quantity) {
        onError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    setBusyId('create-trf');
    try {
      const created = await stockTransferOrderApi.create({
        fromWarehouseId,
        toWarehouseId,
        reason: transferReason.trim() || undefined,
        lines: [
          {
            itemId: transferItemId,
            quantity,
            ...(serialNumbers ? { serialNumbers } : {}),
          },
        ],
      });
      onMessage(t('inventory.transfer.created', { number: created.number }));
      setTransferReason('');
      setTransferSerials('');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function buildSerialLinePayload(
    doc: StockTransferDto,
    opts: {
      availableQty: (line: StockTransferDto['lines'][number]) => number;
      qtyByLine: Record<string, string>;
      serialsByLine: Record<string, string>;
      qtyInvalidKey: string;
      qtyExceedsKey: string;
      nothingKey: string;
    },
  ): Array<{ lineId: string; quantity: number; serialNumbers?: string[] }> {
    const linesPayload: Array<{
      lineId: string;
      quantity: number;
      serialNumbers?: string[];
    }> = [];
    for (const line of doc.lines) {
      const remaining = opts.availableQty(line);
      if (remaining <= 1e-9) continue;
      const raw = opts.qtyByLine[line.id]?.trim();
      const qty = raw === undefined || raw === '' ? remaining : Number(raw);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(t(opts.qtyInvalidKey));
      }
      if (qty > remaining + 1e-9) {
        throw new Error(t(opts.qtyExceedsKey));
      }
      const item = itemMap.get(line.itemId);
      const locked = line.serialNumbers ?? [];
      const isSerial = Boolean(item?.serialTracked) || locked.length > 0;
      const isFullRemaining = Math.abs(qty - remaining) <= 1e-9;
      let serialNumbers: string[] | undefined;
      if (isSerial) {
        const explicit = parseSerialCodesInput(opts.serialsByLine[line.id]);
        if (explicit.length > 0) {
          if (explicit.length !== qty) {
            throw new Error(t('inventory.serial.codesRequired'));
          }
          serialNumbers = explicit;
        } else if (!isFullRemaining) {
          throw new Error(t('inventory.serial.codesRequired'));
        }
      }
      linesPayload.push({
        lineId: line.id,
        quantity: qty,
        ...(serialNumbers ? { serialNumbers } : {}),
      });
    }
    if (!linesPayload.length) {
      throw new Error(t(opts.nothingKey));
    }
    return linesPayload;
  }

  async function runTransferAction(
    doc: StockTransferDto,
    action: 'submit' | 'receive' | 'unreceive' | 'unissue' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    onMessage(null);
    onError(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) {
          return;
        }
        await stockTransferOrderApi.delete(doc.id);
        onMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        await stockTransferOrderApi.submit(doc.id);
        onMessage(t('inventory.transfer.submitted', { number: doc.number }));
      } else if (action === 'receive') {
        const linesPayload = buildSerialLinePayload(doc, {
          availableQty: (line) => Number(line.shippedQuantity) - Number(line.receivedQuantity),
          qtyByLine: receiveQtyByLine,
          serialsByLine: receiveSerialsByLine,
          qtyInvalidKey: 'inventory.transfer.receiveQtyInvalidUi',
          qtyExceedsKey: 'inventory.transfer.receiveQtyExceedsUi',
          nothingKey: 'inventory.transfer.nothingToReceiveUi',
        });
        const updated = await stockTransferOrderApi.receive(doc.id, {
          lines: linesPayload,
        });
        setReceiveQtyByLine({});
        setReceiveSerialsByLine({});
        onMessage(
          t('inventory.transfer.received', {
            number: updated.number,
            status: updated.status,
          }),
        );
      } else if (action === 'unreceive') {
        const linesPayload = buildSerialLinePayload(doc, {
          availableQty: (line) => Number(line.receivedQuantity),
          qtyByLine: unreceiveQtyByLine,
          serialsByLine: unreceiveSerialsByLine,
          qtyInvalidKey: 'inventory.transfer.unreceiveQtyInvalidUi',
          qtyExceedsKey: 'inventory.transfer.unreceiveQtyExceedsUi',
          nothingKey: 'inventory.transfer.nothingToUnreceiveUi',
        });
        const updated = await stockTransferOrderApi.unreceive(doc.id, {
          lines: linesPayload,
        });
        setUnreceiveQtyByLine({});
        setUnreceiveSerialsByLine({});
        onMessage(
          t('inventory.transfer.unreceived', {
            number: updated.number,
            status: updated.status,
          }),
        );
      } else if (action === 'unissue') {
        const linesPayload = buildSerialLinePayload(doc, {
          availableQty: (line) => Number(line.shippedQuantity) - Number(line.receivedQuantity),
          qtyByLine: unissueQtyByLine,
          serialsByLine: unissueSerialsByLine,
          qtyInvalidKey: 'inventory.transfer.unissueQtyInvalidUi',
          qtyExceedsKey: 'inventory.transfer.unissueQtyExceedsUi',
          nothingKey: 'inventory.transfer.nothingToUnissueUi',
        });
        const updated = await stockTransferOrderApi.unissue(doc.id, {
          lines: linesPayload,
        });
        setUnissueQtyByLine({});
        setUnissueSerialsByLine({});
        onMessage(
          t('inventory.transfer.unissued', {
            number: updated.number,
            status: updated.status,
          }),
        );
      } else {
        await stockTransferOrderApi.cancel(doc.id);
        onMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('inventory.transfer.title')}</h2>
      <p className="lede">{t('inventory.transfer.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateTransferOrder}>
        <label>
          {t('inventory.fromWarehouse')}
          <NativeSelect
            name="fromWarehouseId"
            className="w-full"
            value={fromWarehouseId}
            onChange={(e) => setFromWarehouseId(e.target.value)}
            required
          >
            {fulfillmentWarehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.toWarehouse')}
          <NativeSelect
            name="toWarehouseId"
            className="w-full"
            value={toWarehouseId}
            onChange={(e) => setToWarehouseId(e.target.value)}
            required
          >
            {fulfillmentWarehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.item')}
          <NativeSelect
            name="transferItemId"
            className="w-full"
            value={transferItemId}
            onChange={(e) => {
              setTransferItemId(e.target.value);
              setTransferSerials('');
            }}
            required
          >
            {activeItems.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.sku} · {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.quantity')}
          <Input
            name="transferQty"
            value={transferQty}
            onChange={(e) => setTransferQty(e.target.value)}
            required
          />
        </label>
        {itemMap.get(transferItemId)?.serialTracked ? (
          <label>
            {t('inventory.serial.codesLabel')}
            <Textarea
              name="transferSerials"
              className="min-h-16 font-mono text-xs"
              value={transferSerials}
              onChange={(e) => setTransferSerials(e.target.value)}
              placeholder={t('inventory.serial.codesPlaceholder')}
            />
          </label>
        ) : null}
        <label>
          {t('inventory.reasonOptional')}
          <Input
            name="transferReason"
            value={transferReason}
            onChange={(e) => setTransferReason(e.target.value)}
            maxLength={200}
            placeholder={t('inventory.transfer.reasonPlaceholder')}
          />
        </label>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-trf'}>
            {t('inventory.transfer.createDraft')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void onRefresh()}>
            {t('common.refresh')}
          </Button>
        </div>
      </form>

      {transferOrders.length === 0 ? (
        <p className="status-msg">{t('inventory.transfer.empty')}</p>
      ) : (
        <Table className="data-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.docNumber')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('inventory.transfer.route')}</TableHead>
              <TableHead>{t('inventory.lines')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transferOrders.map((doc) => {
              const fromWh = warehouseMap.get(doc.fromWarehouseId);
              const toWh = warehouseMap.get(doc.toWarehouseId);
              const canReceive = doc.status === 'ISSUED' || doc.status === 'PARTIALLY_RECEIVED';
              const canUnreceive =
                doc.status === 'RECEIVED' || doc.status === 'PARTIALLY_RECEIVED';
              const canUnissue =
                doc.status === 'ISSUED' || doc.status === 'PARTIALLY_RECEIVED';
              const hasReceived = doc.lines.some((line) => Number(line.receivedQuantity) > 1e-9);
              const hasInTransit = doc.lines.some(
                (line) => Number(line.shippedQuantity) - Number(line.receivedQuantity) > 1e-9,
              );
              return (
                <TableRow key={doc.id}>
                  <TableCell className="mono">{doc.number}</TableCell>
                  <TableCell>
                    <StatusBadge status={doc.status} />
                  </TableCell>
                  <TableCell>
                    <span className="mono">{fromWh?.code ?? shortId(doc.fromWarehouseId)}</span>
                    {' → '}
                    <span className="mono">{toWh?.code ?? shortId(doc.toWarehouseId)}</span>
                  </TableCell>
                  <TableCell>
                    {doc.lines.map((line) => {
                      const item = itemMap.get(line.itemId);
                      const remaining =
                        Number(line.shippedQuantity) - Number(line.receivedQuantity);
                      const received = Number(line.receivedQuantity);
                      const isSerial =
                        Boolean(item?.serialTracked) || (line.serialNumbers?.length ?? 0) > 0;
                      return (
                        <div key={line.id} className="mb-1">
                          <span className="mono">{item?.sku ?? shortId(line.itemId)}</span>
                          {' · '}
                          {t('inventory.transfer.lineQty', {
                            q: line.quantity,
                            s: line.shippedQuantity,
                            r: line.receivedQuantity,
                          })}
                          {canReceive && remaining > 1e-9 ? (
                            <div className="mt-1 flex flex-col gap-1">
                              <label className="inline-flex items-center gap-1 text-sm">
                                {t('inventory.transfer.receiveThis')}
                                <Input
                                  name="receiveQtyByLine"
                                  style={{ width: '4.5rem' }}
                                  value={receiveQtyByLine[line.id] ?? String(remaining)}
                                  onChange={(e) =>
                                    setReceiveQtyByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              {isSerial ? (
                                <Textarea
                                  name={`receiveSerials-${line.id}`}
                                  className="min-h-14 font-mono text-xs"
                                  value={receiveSerialsByLine[line.id] ?? ''}
                                  onChange={(e) =>
                                    setReceiveSerialsByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={t('inventory.serial.codesPlaceholder')}
                                />
                              ) : null}
                            </div>
                          ) : null}
                          {canUnreceive && received > 1e-9 ? (
                            <div className="mt-1 flex flex-col gap-1">
                              <label className="inline-flex items-center gap-1 text-sm">
                                {t('inventory.transfer.unreceiveThis')}
                                <Input
                                  name="unreceiveQtyByLine"
                                  style={{ width: '4.5rem' }}
                                  value={unreceiveQtyByLine[line.id] ?? String(received)}
                                  onChange={(e) =>
                                    setUnreceiveQtyByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              {isSerial ? (
                                <Textarea
                                  name={`unreceiveSerials-${line.id}`}
                                  className="min-h-14 font-mono text-xs"
                                  value={unreceiveSerialsByLine[line.id] ?? ''}
                                  onChange={(e) =>
                                    setUnreceiveSerialsByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={t('inventory.serial.codesPlaceholder')}
                                />
                              ) : null}
                            </div>
                          ) : null}
                          {canUnissue && remaining > 1e-9 ? (
                            <div className="mt-1 flex flex-col gap-1">
                              <label className="inline-flex items-center gap-1 text-sm">
                                {t('inventory.transfer.unissueThis')}
                                <Input
                                  name="unissueQtyByLine"
                                  style={{ width: '4.5rem' }}
                                  value={unissueQtyByLine[line.id] ?? String(remaining)}
                                  onChange={(e) =>
                                    setUnissueQtyByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              {isSerial ? (
                                <Textarea
                                  name={`unissueSerials-${line.id}`}
                                  className="min-h-14 font-mono text-xs"
                                  value={unissueSerialsByLine[line.id] ?? ''}
                                  onChange={(e) =>
                                    setUnissueSerialsByLine((prev) => ({
                                      ...prev,
                                      [line.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={t('inventory.serial.codesPlaceholder')}
                                />
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {doc.reason ? <div className="status-msg mt-1">{doc.reason}</div> : null}
                  </TableCell>
                  <TableCell>
                    <div className="form-actions flex-wrap">
                      {doc.status === 'DRAFT' ? (
                        <>
                          <Button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'submit')}
                          >
                            {t('inventory.transfer.submitApproval')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runTransferAction(doc, 'delete')}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : null}
                      {doc.status === 'PENDING_APPROVAL' ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runTransferAction(doc, 'cancel')}
                        >
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      {canReceive && hasInTransit ? (
                        <Button
                          type="button"
                          disabled={busyId === doc.id}
                          onClick={() => void runTransferAction(doc, 'receive')}
                        >
                          {t('inventory.transfer.receive')}
                        </Button>
                      ) : null}
                      {canUnreceive && hasReceived ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runTransferAction(doc, 'unreceive')}
                        >
                          {t('inventory.transfer.unreceive')}
                        </Button>
                      ) : null}
                      {canUnissue && hasInTransit ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === doc.id}
                          onClick={() => void runTransferAction(doc, 'unissue')}
                        >
                          {t('inventory.transfer.unissue')}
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
        page={transferOrdersPage}
        totalPages={transferOrdersMeta?.totalPages ?? 1}
        total={transferOrdersMeta?.total ?? transferOrders.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />
    </div>
  );
}
