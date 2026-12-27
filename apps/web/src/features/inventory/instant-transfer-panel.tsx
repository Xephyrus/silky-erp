'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from '@silky/ui';
import type { ItemDto, WarehouseDto } from '@silky/contracts';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from './serial-codes';

type InstantTransferPanelProps = {
  activeItems: ItemDto[];
  fulfillmentWarehouses: WarehouseDto[];
  itemMap: Map<string, ItemDto>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function InstantTransferPanel({
  activeItems,
  fulfillmentWarehouses,
  itemMap,
  onRefresh,
  onMessage,
  onError,
}: InstantTransferPanelProps) {
  const t = useT();
  const [instantItemId, setInstantItemId] = useState('');
  const [instantFromId, setInstantFromId] = useState('');
  const [instantToId, setInstantToId] = useState('');
  const [instantQty, setInstantQty] = useState('1');
  const [instantSerials, setInstantSerials] = useState('');

  useEffect(() => {
    setInstantItemId((value) => value || activeItems[0]?.id || '');
  }, [activeItems]);

  useEffect(() => {
    setInstantFromId((value) => value || fulfillmentWarehouses[0]?.id || '');
    setInstantToId(
      (value) =>
        value ||
        fulfillmentWarehouses[1]?.id ||
        fulfillmentWarehouses[0]?.id ||
        '',
    );
  }, [fulfillmentWarehouses]);

  async function onInstantTransfer(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    const quantity = Number(instantQty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      onError(t('inventory.transfer.qtyInvalidUi'));
      return;
    }
    const instantItem = itemMap.get(instantItemId);
    let serialNumbers: string[] | undefined;
    if (instantItem?.serialTracked) {
      serialNumbers = parseSerialCodesInput(instantSerials);
      if (serialNumbers.length !== quantity) {
        onError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    try {
      await inventoryApi.transferStock({
        itemId: instantItemId,
        fromWarehouseId: instantFromId,
        toWarehouseId: instantToId,
        quantity,
        ...(serialNumbers ? { serialNumbers } : {}),
      });
      setInstantSerials('');
      onMessage(t('inventory.instant.success'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <h2>{t('inventory.instant.title')}</h2>
      <p className="lede">{t('inventory.instant.lede')}</p>
      <form className="form-grid" onSubmit={onInstantTransfer}>
        <label>
          {t('inventory.item')}
          <NativeSelect
            name="instantItemId"
            className="w-full"
            value={instantItemId}
            onChange={(e) => {
              setInstantItemId(e.target.value);
              setInstantSerials('');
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
          {t('inventory.fromWarehouse')}
          <NativeSelect
            name="instantFromId"
            className="w-full"
            value={instantFromId}
            onChange={(e) => setInstantFromId(e.target.value)}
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
            name="instantToId"
            className="w-full"
            value={instantToId}
            onChange={(e) => setInstantToId(e.target.value)}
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
          {t('inventory.quantity')}
          <Input
            name="instantQty"
            value={instantQty}
            onChange={(e) => setInstantQty(e.target.value)}
            required
          />
        </label>
        {itemMap.get(instantItemId)?.serialTracked ? (
          <label>
            {t('inventory.serial.codesLabel')}
            <Textarea
              name="instantSerials"
              className="min-h-16 font-mono text-xs"
              value={instantSerials}
              onChange={(e) => setInstantSerials(e.target.value)}
              placeholder={t('inventory.serial.codesPlaceholder')}
            />
          </label>
        ) : null}
        <div className="form-actions">
          <Button type="submit">{t('inventory.instant.submit')}</Button>
        </div>
      </form>
    </div>
  );
}
