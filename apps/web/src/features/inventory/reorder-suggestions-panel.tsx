'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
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
  PageMeta,
  ReorderSuggestionDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type ReorderSuggestionsPanelProps = {
  warehouses: WarehouseDto[];
  vendors: VendorDto[];
  reorderSuggestions: ReorderSuggestionDto[];
  reorderPage: number;
  reorderMeta: PageMeta | null;
  reorderWarehouseId: string;
  pageBusy: boolean;
  onReorderWarehouseIdChange: (warehouseId: string) => void;
  onLoadReorderPage: (page: number) => void;
  onReloadReorder: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function ReorderSuggestionsPanel({
  warehouses,
  vendors,
  reorderSuggestions,
  reorderPage,
  reorderMeta,
  reorderWarehouseId,
  pageBusy,
  onReorderWarehouseIdChange,
  onLoadReorderPage,
  onReloadReorder,
  onMessage,
  onError,
}: ReorderSuggestionsPanelProps) {
  const t = useT();
  const [reorderVendorId, setReorderVendorId] = useState(
    () => vendors[0]?.id ?? '',
  );
  const [selectedReorderIds, setSelectedReorderIds] = useState<
    Record<string, boolean>
  >({});
  const [reorderQtyByItem, setReorderQtyByItem] = useState<
    Record<string, string>
  >({});
  const [reorderPriceByItem, setReorderPriceByItem] = useState<
    Record<string, string>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );

  useEffect(() => {
    setReorderVendorId((value) => value || vendors[0]?.id || '');
  }, [vendors]);

  useEffect(() => {
    setSelectedReorderIds((prev) => {
      const keep: Record<string, boolean> = {};
      for (const row of reorderSuggestions) {
        if (prev[row.itemId]) keep[row.itemId] = true;
      }
      return keep;
    });
    setReorderQtyByItem((prev) => {
      const nextMap: Record<string, string> = {};
      for (const row of reorderSuggestions) {
        nextMap[row.itemId] = prev[row.itemId] ?? String(row.suggestedQuantity);
      }
      return nextMap;
    });
    setReorderPriceByItem((prev) => {
      const nextMap: Record<string, string> = {};
      for (const row of reorderSuggestions) {
        nextMap[row.itemId] = prev[row.itemId] ?? '0';
      }
      return nextMap;
    });
  }, [reorderSuggestions]);

  async function onCreatePoFromReorder() {
    onMessage(null);
    onError(null);
    if (!reorderVendorId) {
      onError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = reorderSuggestions
      .filter((row) => selectedReorderIds[row.itemId])
      .map((row) => ({
        itemId: row.itemId,
        quantity: Number(reorderQtyByItem[row.itemId] ?? row.suggestedQuantity),
        unitPrice: Number(reorderPriceByItem[row.itemId] ?? 0),
      }));
    if (lines.length === 0) {
      onError(t('inventory.reorder.selectAtLeastOne'));
      return;
    }
    if (
      lines.some(
        (line) =>
          !(line.quantity > 0) ||
          Number.isNaN(line.unitPrice) ||
          line.unitPrice < 0,
      )
    ) {
      onError(t('inventory.reorder.qtyPriceInvalid'));
      return;
    }
    setBusyId('reorder-po');
    try {
      const order = await purchaseApi.createOrder({
        vendorId: reorderVendorId,
        lines,
      });
      setSelectedReorderIds({});
      onMessage(t('inventory.reorder.poCreated', { number: order.number }));
      await onReloadReorder();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('inventory.reorder.title')}</h2>
      <p className="status-msg mt-0">{t('inventory.reorder.lede')}</p>
      <div className="form-grid mb-3">
        <label>
          {t('inventory.reorder.warehouseScope')}
          <NativeSelect
            name="reorderWarehouseId"
            className="w-full"
            value={reorderWarehouseId}
            onChange={(e) => onReorderWarehouseIdChange(e.target.value)}
          >
            <NativeSelectOption value="">
              {t('inventory.reorder.allWarehouses')}
            </NativeSelectOption>
            {fulfillmentWarehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('inventory.vendor')}
          <NativeSelect
            name="reorderVendorId"
            className="w-full"
            value={reorderVendorId}
            onChange={(e) => setReorderVendorId(e.target.value)}
          >
            <NativeSelectOption value="">
              {t('common.pleaseSelect')}
            </NativeSelectOption>
            {vendors.map((vendor) => (
              <NativeSelectOption key={vendor.id} value={vendor.id}>
                {vendor.code} · {vendor.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>
      {reorderSuggestions.length === 0 ? (
        <p className="status-msg">{t('inventory.reorder.empty')}</p>
      ) : (
        <>
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Checkbox
                    name="reorder-select-all"
                    aria-label={t('inventory.reorder.selectAll')}
                    checked={
                      reorderSuggestions.length > 0 &&
                      reorderSuggestions.every(
                        (row) => selectedReorderIds[row.itemId],
                      )
                    }
                    onCheckedChange={(checked) => {
                      const next: Record<string, boolean> = {};
                      if (checked === true) {
                        for (const row of reorderSuggestions) {
                          next[row.itemId] = true;
                        }
                      }
                      setSelectedReorderIds(next);
                    }}
                  />
                </TableHead>
                <TableHead>{t('inventory.sku')}</TableHead>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead className="num">{t('inventory.available')}</TableHead>
                <TableHead className="num">
                  {t('inventory.reorder.openPo')}
                </TableHead>
                <TableHead className="num">
                  {t('inventory.reorder.projectedAvailable')}
                </TableHead>
                <TableHead className="num">{t('inventory.reorderPoint')}</TableHead>
                <TableHead className="num">
                  {t('inventory.reorder.suggestedQty')}
                </TableHead>
                <TableHead className="num">
                  {t('inventory.reorder.unitPrice')}
                </TableHead>
                <TableHead>{t('inventory.reorder.hint')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reorderSuggestions.map((row) => (
                <TableRow
                  key={row.itemId}
                  className={row.belowSafety ? 'text-destructive' : undefined}
                >
                  <TableCell>
                    <Checkbox
                      name="selectedReorderIds"
                      aria-label={t('inventory.reorder.selectRow', {
                        id: row.itemId,
                      })}
                      checked={Boolean(selectedReorderIds[row.itemId])}
                      onCheckedChange={(checked) =>
                        setSelectedReorderIds((prev) => ({
                          ...prev,
                          [row.itemId]: checked === true,
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell className="mono">{row.sku}</TableCell>
                  <TableCell>
                    {row.name}
                    <span className="status-msg"> · {row.unit}</span>
                  </TableCell>
                  <TableCell className="num">{row.availableQuantity}</TableCell>
                  <TableCell className="num">{row.openPurchaseQuantity}</TableCell>
                  <TableCell className="num">
                    {row.projectedAvailableQuantity}
                  </TableCell>
                  <TableCell className="num">{row.reorderPoint}</TableCell>
                  <TableCell className="num">
                    <Input
                      name="reorderQtyByItem"
                      className="num"
                      value={
                        reorderQtyByItem[row.itemId] ??
                        String(row.suggestedQuantity)
                      }
                      onChange={(e) =>
                        setReorderQtyByItem((prev) => ({
                          ...prev,
                          [row.itemId]: e.target.value,
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell className="num">
                    <Input
                      name="reorderPriceByItem"
                      className="num"
                      value={reorderPriceByItem[row.itemId] ?? '0'}
                      onChange={(e) =>
                        setReorderPriceByItem((prev) => ({
                          ...prev,
                          [row.itemId]: e.target.value,
                        }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    {row.belowSafety
                      ? t('inventory.reorder.belowSafety')
                      : t('inventory.reorder.belowReorder')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-actions mt-3">
            <Button
              type="button"
              disabled={busyId === 'reorder-po'}
              onClick={() => void onCreatePoFromReorder()}
            >
              {busyId === 'reorder-po'
                ? t('inventory.reorder.generating')
                : t('inventory.reorder.createDraftPo')}
            </Button>
          </div>
        </>
      )}
      <Pager
        page={reorderPage}
        totalPages={reorderMeta?.totalPages ?? 1}
        total={reorderMeta?.total ?? reorderSuggestions.length}
        busy={pageBusy}
        onChange={onLoadReorderPage}
      />
    </div>
  );
}
