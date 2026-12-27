'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from '@silky/ui';
import type {
  ItemDto,
  LotDto,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from './serial-codes';

export function InventoryAdjustSection() {
  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [lots, setLots] = useState<LotDto[]>([]);
  const [binsByWarehouse, setBinsByWarehouse] = useState<
    Record<string, WarehouseBinDto[]>
  >({});
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [adjustItemId, setAdjustItemId] = useState('');
  const [adjustWarehouseId, setAdjustWarehouseId] = useState('');
  const [adjustBinId, setAdjustBinId] = useState('');
  const [adjustLotCode, setAdjustLotCode] = useState('');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustSerials, setAdjustSerials] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const activeItems = useMemo(
    () => items.filter((item) => item.isActive),
    [items],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const adjustBins = binsByWarehouse[adjustWarehouseId] ?? [];
  const adjustLotSuggestions = useMemo(
    () => lots.filter((lot) => lot.itemId === adjustItemId),
    [lots, adjustItemId],
  );

  const loadBins = useCallback(
    async (warehouseId: string) => {
      if (!warehouseId) return;
      try {
        const bins = await inventoryApi.listWarehouseBins(warehouseId);
        setBinsByWarehouse((prev) => ({ ...prev, [warehouseId]: bins }));
      } catch (err) {
        setError(formatPanelError(err, t));
      }
    },
    [t],
  );

  const loadLots = useCallback(async () => {
    try {
      const paged = await inventoryApi.listLots({ page: 1, pageSize: 100 });
      setLots(paged.items);
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }, [t]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, lotsPage] = await Promise.all([
        inventoryApi
          .listItems({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        inventoryApi.listLots({ page: 1, pageSize: 100 }),
      ]);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setLots(lotsPage.items);
      const firstActive =
        nextItems.find((item) => item.isActive) ?? nextItems[0];
      const operable = nextWarehouses.filter((warehouse) => !warehouse.isTransit);
      setAdjustItemId((value) => value || firstActive?.id || '');
      setAdjustWarehouseId((value) => value || operable[0]?.id || '');
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!adjustWarehouseId) return;
    void loadBins(adjustWarehouseId);
  }, [adjustWarehouseId, loadBins]);

  useEffect(() => {
    const bins = binsByWarehouse[adjustWarehouseId];
    if (!bins?.length) return;
    const def = bins.find((b) => b.isDefault) ?? bins[0];
    if (def && (!adjustBinId || !bins.some((b) => b.id === adjustBinId))) {
      setAdjustBinId(def.id);
    }
  }, [adjustWarehouseId, adjustBinId, binsByWarehouse]);

  async function onAdjust(event: SubmitEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(adjustQty);
    if (!Number.isFinite(quantity) || quantity === 0) {
      setError(t('inventory.adjust.qtyInvalid'));
      return;
    }
    const reason = adjustReason.trim();
    if (!reason) {
      setError(t('inventory.adjust.reasonRequiredUi'));
      return;
    }
    const item = itemMap.get(adjustItemId);
    let serialNumbers: string[] | undefined;
    if (item?.serialTracked) {
      serialNumbers = parseSerialCodesInput(adjustSerials);
      if (serialNumbers.length !== Math.abs(quantity)) {
        setError(t('inventory.serial.codesRequired'));
        return;
      }
    }
    try {
      await inventoryApi.adjustStock({
        itemId: adjustItemId,
        warehouseId: adjustWarehouseId,
        binId: adjustBinId || undefined,
        lotCode: adjustLotCode.trim() || undefined,
        quantity,
        reason,
        ...(serialNumbers ? { serialNumbers } : {}),
      });
      setAdjustReason('');
      setAdjustSerials('');
      setMessage(t('inventory.adjust.success'));
      await refresh();
      if (adjustWarehouseId) await loadBins(adjustWarehouseId);
      await loadLots();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  if (!hasLoaded) {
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
        <h2>{t('inventory.adjust.title')}</h2>
        <form className="form-grid" onSubmit={onAdjust}>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="adjustItemId"
              className="w-full"
              value={adjustItemId}
              onChange={(e) => {
                setAdjustItemId(e.target.value);
                setAdjustSerials('');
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
            {t('inventory.warehouse')}
            <NativeSelect
              name="adjustWarehouseId"
              className="w-full"
              value={adjustWarehouseId}
              onChange={(e) => {
                setAdjustWarehouseId(e.target.value);
                setAdjustBinId('');
              }}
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
            {t('inventory.bin')}
            <NativeSelect
              name="adjustBinId"
              className="w-full"
              value={adjustBinId}
              onChange={(e) => setAdjustBinId(e.target.value)}
            >
              <NativeSelectOption value="">
                {t('inventory.adjust.defaultBin')}
              </NativeSelectOption>
              {adjustBins.map((bin) => (
                <NativeSelectOption key={bin.id} value={bin.id}>
                  {bin.code}
                  {bin.isDefault ? t('inventory.bins.defaultSuffix') : ''} ·{' '}
                  {bin.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.lot')}
            <Input
              name="adjustLotCode"
              list="adjust-lot-suggestions"
              value={adjustLotCode}
              onChange={(e) => setAdjustLotCode(e.target.value)}
              placeholder={t('inventory.adjust.lotPlaceholder')}
              maxLength={64}
            />
            <datalist id="adjust-lot-suggestions">
              {adjustLotSuggestions.map((lot) => (
                <option key={lot.id} value={lot.code}>
                  {lot.status}
                  {lot.expiryDate ? ` · ${lot.expiryDate}` : ''}
                </option>
              ))}
            </datalist>
          </label>
          <label>
            {t('inventory.adjust.signedQty')}
            <Input
              name="adjustQty"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </label>
          {itemMap.get(adjustItemId)?.serialTracked ? (
            <label>
              {t('inventory.serial.codesLabel')}
              <Textarea
                name="adjustSerials"
                className="min-h-16 font-mono text-xs"
                value={adjustSerials}
                onChange={(e) => setAdjustSerials(e.target.value)}
                placeholder={t('inventory.serial.codesPlaceholder')}
              />
            </label>
          ) : null}
          <label>
            {t('inventory.reason')}
            <Input
              name="adjustReason"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
              maxLength={200}
              placeholder={t('inventory.adjust.reasonPlaceholder')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.adjust.submit')}</Button>
          </div>
        </form>
      </div>
    </>
  );
}
