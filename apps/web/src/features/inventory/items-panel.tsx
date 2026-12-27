'use client';

import { useState, type SubmitEvent } from 'react';
import {
  Button,
  Checkbox,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type { ItemDto, PageMeta } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type ItemsPanelProps = {
  items: ItemDto[];
  itemPage: number;
  itemMeta: PageMeta | null;
  showDeletedItems: boolean;
  pageBusy: boolean;
  loading: boolean;
  onShowDeletedChange: (checked: boolean) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

function parseOptionalQty(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return Number(trimmed);
}

export function ItemsPanel({
  items,
  itemPage,
  itemMeta,
  showDeletedItems,
  pageBusy,
  loading,
  onShowDeletedChange,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: ItemsPanelProps) {
  const t = useT();

  const [sku, setSku] = useState('');
  const [itemName, setItemName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [category, setCategory] = useState('');
  const [safetyStock, setSafetyStock] = useState('');
  const [reorderPoint, setReorderPoint] = useState('');
  const [inspectionRequired, setInspectionRequired] = useState(false);
  const [serialTracked, setSerialTracked] = useState(false);

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editSku, setEditSku] = useState('');
  const [editName, setEditName] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editSafetyStock, setEditSafetyStock] = useState('');
  const [editReorderPoint, setEditReorderPoint] = useState('');
  const [editInspectionRequired, setEditInspectionRequired] = useState(false);
  const [editSerialTracked, setEditSerialTracked] = useState(false);
  const [editActive, setEditActive] = useState(true);

  function startEditItem(item: ItemDto) {
    setEditingItemId(item.id);
    setEditSku(item.sku);
    setEditName(item.name);
    setEditUnit(item.unit);
    setEditCategory(item.category ?? '');
    setEditSafetyStock(item.safetyStock == null ? '' : String(item.safetyStock));
    setEditReorderPoint(
      item.reorderPoint == null ? '' : String(item.reorderPoint),
    );
    setEditInspectionRequired(Boolean(item.inspectionRequired));
    setEditSerialTracked(Boolean(item.serialTracked));
    setEditActive(item.isActive);
  }

  async function onCreateItem(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.createItem({
        sku: sku.trim(),
        name: itemName.trim(),
        unit: unit.trim() || 'kg',
        category: category.trim() || undefined,
        safetyStock: parseOptionalQty(safetyStock),
        reorderPoint: parseOptionalQty(reorderPoint),
        inspectionRequired,
        serialTracked,
      });
      setSku('');
      setItemName('');
      setCategory('');
      setSafetyStock('');
      setReorderPoint('');
      setInspectionRequired(false);
      setSerialTracked(false);
      onMessage(t('inventory.items.created'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onUpdateItem(event: SubmitEvent) {
    event.preventDefault();
    if (!editingItemId) return;
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.updateItem(editingItemId, {
        sku: editSku.trim(),
        name: editName.trim(),
        unit: editUnit.trim(),
        category: editCategory.trim() || null,
        safetyStock: parseOptionalQty(editSafetyStock),
        reorderPoint: parseOptionalQty(editReorderPoint),
        inspectionRequired: editInspectionRequired,
        serialTracked: editSerialTracked,
        isActive: editActive,
      });
      setEditingItemId(null);
      onMessage(t('inventory.items.updated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onRestoreItem(item: ItemDto) {
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.restoreItem(item.id);
      onMessage(t('inventory.items.restored'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onDeleteItem(item: ItemDto) {
    if (!window.confirm(t('inventory.items.confirmDelete', { sku: item.sku }))) {
      return;
    }
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.deleteItem(item.id);
      if (editingItemId === item.id) setEditingItemId(null);
      onMessage(t('inventory.items.deleted'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar">
        <h2>{t('inventory.items.title')}</h2>
        <Field orientation="horizontal" className="w-auto items-center gap-2">
          <Checkbox
            id="show-deleted-items"
            name="showDeletedItems"
            checked={showDeletedItems}
            onCheckedChange={(checked) => {
              onShowDeletedChange(checked === true);
            }}
          />
          <FieldLabel
            htmlFor="show-deleted-items"
            className="h-4 items-center leading-none"
          >
            {t('common.showDeleted')}
          </FieldLabel>
        </Field>
      </div>
      <Table className={loading ? 'table table-busy' : 'table'}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('inventory.sku')}</TableHead>
            <TableHead>{t('common.name')}</TableHead>
            <TableHead>{t('inventory.unit')}</TableHead>
            <TableHead>{t('inventory.category')}</TableHead>
            <TableHead className="num">{t('inventory.safetyStock')}</TableHead>
            <TableHead className="num">{t('inventory.reorderPoint')}</TableHead>
            <TableHead>{t('inventory.inspectionRequired')}</TableHead>
            <TableHead>{t('inventory.serialTracked')}</TableHead>
            <TableHead>{t('common.status')}</TableHead>
            <TableHead>{t('common.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="mono">{item.sku}</TableCell>
              <TableCell>{item.name}</TableCell>
              <TableCell>{item.unit}</TableCell>
              <TableCell>{item.category ?? '—'}</TableCell>
              <TableCell className="num">{item.safetyStock ?? '—'}</TableCell>
              <TableCell className="num">{item.reorderPoint ?? '—'}</TableCell>
              <TableCell>
                {item.inspectionRequired ? t('common.yes') : t('common.no')}
              </TableCell>
              <TableCell>
                {item.serialTracked ? t('common.yes') : t('common.no')}
              </TableCell>
              <TableCell>
                {item.isActive ? t('common.active') : t('common.inactive')}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-2">
                  {showDeletedItems ? (
                    <Button
                      variant="secondary"
                      onClick={() => void onRestoreItem(item)}
                    >
                      {t('common.restore')}
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => startEditItem(item)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void onDeleteItem(item)}
                      >
                        {t('common.delete')}
                      </Button>
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!showDeletedItems ? (
        <>
          <form className="form-grid mt-4" onSubmit={onCreateItem}>
            <label>
              SKU
              <Input
                name="sku"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                name="itemName"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('inventory.unit')}
              <Input
                name="unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                required
              />
            </label>
            <label>
              {t('inventory.category')}
              <Input
                name="category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('inventory.safetyStock')}
              <Input
                name="safetyStock"
                type="number"
                min="0"
                step="any"
                value={safetyStock}
                onChange={(e) => setSafetyStock(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <label>
              {t('inventory.reorderPoint')}
              <Input
                name="reorderPoint"
                type="number"
                min="0"
                step="any"
                value={reorderPoint}
                onChange={(e) => setReorderPoint(e.target.value)}
                placeholder={t('common.optional')}
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="create-inspection-required"
                checked={inspectionRequired}
                onCheckedChange={(checked) =>
                  setInspectionRequired(checked === true)
                }
              />
              <FieldLabel htmlFor="create-inspection-required">
                {t('inventory.inspectionRequired')}
              </FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="create-serial-tracked"
                checked={serialTracked}
                onCheckedChange={(checked) =>
                  setSerialTracked(checked === true)
                }
              />
              <FieldLabel htmlFor="create-serial-tracked">
                {t('inventory.serialTracked')}
              </FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">{t('inventory.items.create')}</Button>
            </div>
          </form>
          {editingItemId ? (
            <form className="form-grid mt-4" onSubmit={onUpdateItem}>
              <label>
                SKU
                <Input
                  name="editSku"
                  value={editSku}
                  onChange={(e) => setEditSku(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('common.name')}
                <Input
                  name="editName"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('inventory.unit')}
                <Input
                  name="editUnit"
                  value={editUnit}
                  onChange={(e) => setEditUnit(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('inventory.category')}
                <Input
                  name="editCategory"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('inventory.safetyStock')}
                <Input
                  name="editSafetyStock"
                  type="number"
                  min="0"
                  step="any"
                  value={editSafetyStock}
                  onChange={(e) => setEditSafetyStock(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('inventory.reorderPoint')}
                <Input
                  name="editReorderPoint"
                  type="number"
                  min="0"
                  step="any"
                  value={editReorderPoint}
                  onChange={(e) => setEditReorderPoint(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <Field
                orientation="horizontal"
                className="w-auto items-center gap-2"
              >
                <Checkbox
                  id="edit-inspection-required"
                  checked={editInspectionRequired}
                  onCheckedChange={(checked) =>
                    setEditInspectionRequired(checked === true)
                  }
                />
                <FieldLabel htmlFor="edit-inspection-required">
                  {t('inventory.inspectionRequired')}
                </FieldLabel>
              </Field>
              <Field
                orientation="horizontal"
                className="w-auto items-center gap-2"
              >
                <Checkbox
                  id="edit-serial-tracked"
                  checked={editSerialTracked}
                  onCheckedChange={(checked) =>
                    setEditSerialTracked(checked === true)
                  }
                />
                <FieldLabel htmlFor="edit-serial-tracked">
                  {t('inventory.serialTracked')}
                </FieldLabel>
              </Field>
              <Field
                orientation="horizontal"
                className="w-auto items-center gap-2"
              >
                <Checkbox
                  id="edit-active-item"
                  name="editActive"
                  checked={editActive}
                  onCheckedChange={(checked) => setEditActive(checked === true)}
                />
                <FieldLabel htmlFor="edit-active-item">
                  {t('common.active')}
                </FieldLabel>
              </Field>
              <div className="form-actions">
                <Button type="submit">{t('inventory.items.save')}</Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingItemId(null)}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
      <Pager
        page={itemPage}
        totalPages={itemMeta?.totalPages ?? 1}
        total={itemMeta?.total ?? items.length}
        busy={pageBusy}
        onChange={onLoadPage}
      />
    </div>
  );
}
