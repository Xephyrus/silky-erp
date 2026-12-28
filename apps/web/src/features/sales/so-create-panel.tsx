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
import type { CustomerDto, ItemDto } from '@silky/contracts';
import { salesApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { newDraftLine, type DraftLine } from './sales-helpers';

type SoCreatePanelProps = {
  customers: CustomerDto[];
  activeItems: ItemDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function SoCreatePanel({
  customers,
  activeItems,
  onRefresh,
  onMessage,
  onError,
}: SoCreatePanelProps) {
  const t = useT();
  const [soCustomerId, setSoCustomerId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  useEffect(() => {
    setSoCustomerId((value) => value || customers[0]?.id || '');
  }, [customers]);

  useEffect(() => {
    const firstActive = activeItems[0];
    if (!firstActive) return;
    setDraftLines((prev) => {
      if (prev.length === 1 && !prev[0].itemId) {
        return [{ ...prev[0], itemId: firstActive.id }];
      }
      return prev.map((line) => (line.itemId ? line : { ...line, itemId: firstActive.id }));
    });
  }, [activeItems]);

  async function resolveUnitPriceFor(customerId: string, itemId: string): Promise<string | null> {
    if (!customerId || !itemId) return null;
    try {
      const hit = await salesApi.resolvePrice({ customerId, itemId });
      return hit.unitPrice == null ? null : String(hit.unitPrice);
    } catch {
      return null;
    }
  }

  async function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    if (patch.itemId) {
      const unitPrice = await resolveUnitPriceFor(soCustomerId, patch.itemId);
      setDraftLines((prev) =>
        prev.map((line) =>
          line.key === key
            ? { ...line, ...patch, ...(unitPrice != null ? { unitPrice } : {}) }
            : line,
        ),
      );
      return;
    }
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function onSoCustomerChange(customerId: string) {
    setSoCustomerId(customerId);
    const next = await Promise.all(
      draftLines.map(async (line) => {
        if (!line.itemId) return line;
        const unitPrice = await resolveUnitPriceFor(customerId, line.itemId);
        return unitPrice == null ? line : { ...line, unitPrice };
      }),
    );
    setDraftLines(next);
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? '';
    void (async () => {
      const unitPrice = (await resolveUnitPriceFor(soCustomerId, itemId)) ?? '';
      setDraftLines((prev) => [...prev, newDraftLine(itemId, unitPrice)]);
    })();
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  async function onCreateOrder(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    const lines = draftLines.map((line) => {
      const unitPriceRaw = line.unitPrice.trim();
      return {
        itemId: line.itemId,
        quantity: Number(line.quantity),
        ...(unitPriceRaw === '' ? {} : { unitPrice: Number(unitPriceRaw) }),
      };
    });
    if (
      lines.length === 0 ||
      lines.some(
        (line) =>
          !line.itemId ||
          !(line.quantity > 0) ||
          (line.unitPrice !== undefined &&
            (!Number.isFinite(line.unitPrice) || line.unitPrice < 0)),
      )
    ) {
      onError(t('sales.so.linesInvalid'));
      return;
    }
    try {
      await salesApi.createOrder({
        customerId: soCustomerId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? '';
      const unitPrice = (await resolveUnitPriceFor(soCustomerId, defaultItemId)) ?? '';
      setDraftLines([newDraftLine(defaultItemId, unitPrice)]);
      onMessage(t('sales.so.created'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <h2>{t('sales.so.createTitle')}</h2>
      <form onSubmit={(e) => void onCreateOrder(e)}>
        <label>
          {t('sales.so.customer')}
          <NativeSelect
            name="soCustomerId"
            className="w-full"
            value={soCustomerId}
            onChange={(e) => void onSoCustomerChange(e.target.value)}
            required
          >
            {customers.map((customer) => (
              <NativeSelectOption key={customer.id} value={customer.id}>
                {customer.code} · {customer.name}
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
                    onChange={(e) => void updateDraftLine(line.key, { itemId: e.target.value })}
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
                    {t('sales.lines.remove')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={addDraftLine}>
            {t('sales.lines.add')}
          </Button>
          <Button type="submit">{t('sales.so.createDraft')}</Button>
        </div>
      </form>
    </div>
  );
}
