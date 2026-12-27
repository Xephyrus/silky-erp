'use client';

import { useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  Button,
  Checkbox,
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
import type { ItemDto, LotDto, PageMeta } from '@silky/contracts';
import { LotStatus } from '@silky/common';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const LOT_STATUSES = [
  LotStatus.ACTIVE,
  LotStatus.QUARANTINE,
  LotStatus.EXPIRED,
  LotStatus.CLOSED,
] as const;

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

type LotsPanelProps = {
  items: ItemDto[];
  liveItems: ItemDto[];
  lots: LotDto[];
  lotPage: number;
  lotMeta: PageMeta | null;
  showDeletedLots: boolean;
  lotFilterItemId: string;
  pageBusy: boolean;
  onShowDeletedChange: (checked: boolean) => void;
  onLotFilterItemChange: (itemId: string) => void;
  onLoadLots: (page?: number) => void;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function LotsPanel({
  items,
  liveItems,
  lots,
  lotPage,
  lotMeta,
  showDeletedLots,
  lotFilterItemId,
  pageBusy,
  onShowDeletedChange,
  onLotFilterItemChange,
  onLoadLots,
  onMessage,
  onError,
}: LotsPanelProps) {
  const t = useT();

  const [lotItemId, setLotItemId] = useState('');
  const [lotCode, setLotCode] = useState('');
  const [lotExpiryDate, setLotExpiryDate] = useState('');
  const [lotStatus, setLotStatus] = useState<LotStatus>(LotStatus.ACTIVE);
  const [lotNotes, setLotNotes] = useState('');
  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [editLotCode, setEditLotCode] = useState('');
  const [editLotExpiryDate, setEditLotExpiryDate] = useState('');
  const [editLotStatus, setEditLotStatus] = useState<LotStatus>(LotStatus.ACTIVE);
  const [editLotNotes, setEditLotNotes] = useState('');

  const activeItems = useMemo(
    () => liveItems.filter((item) => item.isActive),
    [liveItems],
  );
  const itemMap = useMemo(
    () => new Map(liveItems.map((item) => [item.id, item])),
    [liveItems],
  );

  useEffect(() => {
    setLotItemId((value) => value || activeItems[0]?.id || '');
  }, [activeItems]);

  function startEditLot(lot: LotDto) {
    setEditingLotId(lot.id);
    setEditLotCode(lot.code);
    setEditLotExpiryDate(lot.expiryDate ?? '');
    setEditLotStatus(lot.status);
    setEditLotNotes(lot.notes ?? '');
  }

  async function onCreateLot(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    if (!lotItemId) {
      onError(t('inventory.validation.selectItem'));
      return;
    }
    const code = lotCode.trim();
    if (!code) {
      onError(t('inventory.lots.codeRequired'));
      return;
    }
    try {
      await inventoryApi.createLot({
        itemId: lotItemId,
        code,
        expiryDate: lotExpiryDate.trim() || null,
        status: lotStatus,
        notes: lotNotes.trim() || null,
      });
      setLotCode('');
      setLotExpiryDate('');
      setLotStatus(LotStatus.ACTIVE);
      setLotNotes('');
      onMessage(t('inventory.lots.created'));
      onLoadLots();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onUpdateLot(event: SubmitEvent) {
    event.preventDefault();
    if (!editingLotId) return;
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.updateLot(editingLotId, {
        code: editLotCode.trim(),
        expiryDate: editLotExpiryDate.trim() || null,
        status: editLotStatus,
        notes: editLotNotes.trim() || null,
      });
      setEditingLotId(null);
      onMessage(t('inventory.lots.updated'));
      onLoadLots(lotPage);
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onDeleteLot(lot: LotDto) {
    if (!window.confirm(t('inventory.lots.confirmDelete', { code: lot.code }))) {
      return;
    }
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.deleteLot(lot.id);
      if (editingLotId === lot.id) setEditingLotId(null);
      onMessage(t('inventory.lots.deleted', { code: lot.code }));
      onLoadLots(lotPage);
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onRestoreLot(lot: LotDto) {
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.restoreLot(lot.id);
      onMessage(t('inventory.lots.restored', { code: lot.code }));
      onLoadLots(lotPage);
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar">
        <h2>{t('inventory.lots.title')}</h2>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            id="show-deleted-lots"
            name="showDeletedLots"
            checked={showDeletedLots}
            onCheckedChange={(checked) => {
              onShowDeletedChange(checked === true);
            }}
          />
          <FieldLabel
            htmlFor="show-deleted-lots"
            className="h-4 items-center leading-none"
          >
            {t('common.showDeleted')}
          </FieldLabel>
        </label>
      </div>
      <p className="lede">{t('inventory.lots.lede')}</p>
      <div className="form-grid mb-3">
        <label>
          {t('inventory.lots.filterItem')}
          <NativeSelect
            name="lotFilterItemId"
            className="w-full"
            value={lotFilterItemId}
            onChange={(e) => onLotFilterItemChange(e.target.value)}
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {items.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.sku} · {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>
      {lots.length === 0 ? (
        <p className="status-msg">{t('inventory.lots.empty')}</p>
      ) : (
        <Table className="table mb-3">
          <TableHeader>
            <TableRow>
              <TableHead>{t('inventory.item')}</TableHead>
              <TableHead>{t('inventory.lot')}</TableHead>
              <TableHead>{t('inventory.expiryDate')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead>{t('common.notes')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lots.map((lot) => {
              const item = itemMap.get(lot.itemId);
              return (
                <TableRow key={lot.id}>
                  <TableCell className="mono">
                    {item ? `${item.sku}` : shortId(lot.itemId)}
                  </TableCell>
                  <TableCell className="mono">{lot.code}</TableCell>
                  <TableCell className="mono">
                    {lot.expiryDate || '—'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={lot.status} />
                  </TableCell>
                  <TableCell>{lot.notes || '—'}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {showDeletedLots ? (
                        <Button
                          variant="secondary"
                          onClick={() => void onRestoreLot(lot)}
                        >
                          {t('common.restore')}
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => startEditLot(lot)}
                          >
                            {t('common.edit')}
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => void onDeleteLot(lot)}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <form className="form-grid" onSubmit={(e) => void onCreateLot(e)}>
        <label>
          {t('inventory.item')}
          <NativeSelect
            name="lotItemId"
            className="w-full"
            value={lotItemId}
            onChange={(e) => setLotItemId(e.target.value)}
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
          {t('inventory.lotCode')}
          <Input
            name="lotCode"
            className="mono"
            value={lotCode}
            onChange={(e) => setLotCode(e.target.value)}
            required
            maxLength={64}
          />
        </label>
        <label>
          {t('inventory.expiryDate')}
          <Input
            name="lotExpiryDate"
            type="date"
            value={lotExpiryDate}
            onChange={(e) => setLotExpiryDate(e.target.value)}
          />
        </label>
        <label>
          {t('common.status')}
          <NativeSelect
            name="lotStatus"
            className="w-full"
            value={lotStatus}
            onChange={(e) => setLotStatus(e.target.value as LotStatus)}
          >
            {LOT_STATUSES.map((status) => (
              <NativeSelectOption key={status} value={status}>
                {status}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('common.notes')}
          <Input
            name="lotNotes"
            value={lotNotes}
            onChange={(e) => setLotNotes(e.target.value)}
            maxLength={500}
            placeholder={t('common.optional')}
          />
        </label>
        <div className="form-actions">
          <Button type="submit">{t('inventory.lots.create')}</Button>
        </div>
      </form>
      {editingLotId ? (
        <form className="form-grid mt-4" onSubmit={(e) => void onUpdateLot(e)}>
          <label>
            {t('inventory.lotCode')}
            <Input
              name="editLotCode"
              className="mono"
              value={editLotCode}
              onChange={(e) => setEditLotCode(e.target.value)}
              required
              maxLength={64}
            />
          </label>
          <label>
            {t('inventory.expiryDate')}
            <Input
              name="editLotExpiryDate"
              type="date"
              value={editLotExpiryDate}
              onChange={(e) => setEditLotExpiryDate(e.target.value)}
            />
          </label>
          <label>
            {t('common.status')}
            <NativeSelect
              name="editLotStatus"
              className="w-full"
              value={editLotStatus}
              onChange={(e) => setEditLotStatus(e.target.value as LotStatus)}
            >
              {LOT_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.notes')}
            <Input
              name="editLotNotes"
              value={editLotNotes}
              onChange={(e) => setEditLotNotes(e.target.value)}
              maxLength={500}
            />
          </label>
          <div className="form-actions">
            <Button type="submit">{t('inventory.lots.save')}</Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditingLotId(null)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
      <Pager
        page={lotPage}
        totalPages={lotMeta?.totalPages ?? 1}
        total={lotMeta?.total ?? lots.length}
        busy={pageBusy}
        onChange={(page) => onLoadLots(page)}
      />
    </div>
  );
}
