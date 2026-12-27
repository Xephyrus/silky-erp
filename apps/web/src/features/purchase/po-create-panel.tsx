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
} from '@silky/ui';
import type { ItemDto, VendorDto } from '@silky/contracts';
import { purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { newDraftLine, type DraftLine } from './purchase-helpers';

type PoCreatePanelProps = {
  vendors: VendorDto[];
  activeItems: ItemDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function PoCreatePanel({
  vendors,
  activeItems,
  onRefresh,
  onMessage,
  onError,
}: PoCreatePanelProps) {
  const t = useT();
  const [poVendorId, setPoVendorId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  useEffect(() => {
    setPoVendorId((value) => value || vendors[0]?.id || '');
  }, [vendors]);

  useEffect(() => {
    const firstActive = activeItems[0];
    if (!firstActive) return;
    setDraftLines((prev) => {
      if (prev.length === 1 && !prev[0].itemId) {
        return [{ ...prev[0], itemId: firstActive.id }];
      }
      return prev.map((line) =>
        line.itemId ? line : { ...line, itemId: firstActive.id },
      );
    });
  }, [activeItems]);

  function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    setDraftLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? '';
    setDraftLines((prev) => [...prev, newDraftLine(itemId)]);
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) =>
      prev.length <= 1 ? prev : prev.filter((line) => line.key !== key),
    );
  }

  async function onCreateOrder(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    const lines = draftLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      onError(t('purchase.po.linesInvalid'));
      return;
    }
    try {
      await purchaseApi.createOrder({
        vendorId: poVendorId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      onMessage(t('purchase.po.created'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <h2>{t('purchase.po.createTitle')}</h2>
      <form onSubmit={(e) => void onCreateOrder(e)}>
        <label>
          {t('inventory.vendor')}
          <NativeSelect
            name="poVendorId"
            className="w-full"
            value={poVendorId}
            onChange={(e) => setPoVendorId(e.target.value)}
            required
          >
            {vendors.map((vendor) => (
              <NativeSelectOption key={vendor.id} value={vendor.id}>
                {vendor.code} · {vendor.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Table className="table mt-3">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.item')}</TableHead>
              <TableHead>{t('inventory.quantity')}</TableHead>
              <TableHead>{t('common.unitPrice')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draftLines.map((line) => (
              <TableRow key={line.key}>
                <TableCell>
                  <NativeSelect
                    name="line-itemId"
                    className="w-full"
                    value={line.itemId}
                    onChange={(e) => updateDraftLine(line.key, { itemId: e.target.value })}
                    required
                  >
                    {activeItems.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <Input
                    name="line-quantity"
                    value={line.quantity}
                    onChange={(e) => updateDraftLine(line.key, { quantity: e.target.value })}
                    required
                  />
                </TableCell>
                <TableCell>
                  <Input
                    name="line-unitPrice"
                    value={line.unitPrice}
                    onChange={(e) => updateDraftLine(line.key, { unitPrice: e.target.value })}
                    required
                  />
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={draftLines.length <= 1}
                    onClick={() => removeDraftLine(line.key)}
                  >
                    {t('purchase.lines.remove')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={addDraftLine}>
            {t('purchase.lines.add')}
          </Button>
          <Button type="submit">{t('purchase.po.createDraft')}</Button>
        </div>
      </form>
    </div>
  );
}
