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
import type { PageMeta, WarehouseDto } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type WarehousesPanelProps = {
  warehouses: WarehouseDto[];
  warehousePage: number;
  warehouseMeta: PageMeta | null;
  showDeletedWarehouses: boolean;
  pageBusy: boolean;
  onShowDeletedChange: (checked: boolean) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function WarehousesPanel({
  warehouses,
  warehousePage,
  warehouseMeta,
  showDeletedWarehouses,
  pageBusy,
  onShowDeletedChange,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: WarehousesPanelProps) {
  const t = useT();

  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [editWhCode, setEditWhCode] = useState('');
  const [editWhName, setEditWhName] = useState('');

  function startEditWarehouse(warehouse: WarehouseDto) {
    setEditingWhId(warehouse.id);
    setEditWhCode(warehouse.code);
    setEditWhName(warehouse.name);
  }

  async function onCreateWarehouse(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.createWarehouse({
        code: whCode.trim(),
        name: whName.trim(),
      });
      setWhCode('');
      setWhName('');
      onMessage(t('inventory.warehouses.created'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onUpdateWarehouse(event: SubmitEvent) {
    event.preventDefault();
    if (!editingWhId) return;
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.updateWarehouse(editingWhId, {
        code: editWhCode.trim(),
        name: editWhName.trim(),
      });
      setEditingWhId(null);
      onMessage(t('inventory.warehouses.updated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onRestoreWarehouse(warehouse: WarehouseDto) {
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.restoreWarehouse(warehouse.id);
      onMessage(t('inventory.warehouses.restored'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onDeleteWarehouse(warehouse: WarehouseDto) {
    if (
      !window.confirm(
        t('inventory.warehouses.confirmDelete', { code: warehouse.code }),
      )
    ) {
      return;
    }
    onMessage(null);
    onError(null);
    try {
      await inventoryApi.deleteWarehouse(warehouse.id);
      if (editingWhId === warehouse.id) setEditingWhId(null);
      onMessage(t('inventory.warehouses.deleted'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar">
        <h2>{t('inventory.warehouses.title')}</h2>
        <Field orientation="horizontal" className="w-auto items-center gap-2">
          <Checkbox
            id="show-deleted-warehouses"
            name="showDeletedWarehouses"
            checked={showDeletedWarehouses}
            onCheckedChange={(checked) => {
              onShowDeletedChange(checked === true);
            }}
          />
          <FieldLabel
            htmlFor="show-deleted-warehouses"
            className="h-4 items-center leading-none"
          >
            {t('common.showDeleted')}
          </FieldLabel>
        </Field>
      </div>
      <Table className="table">
        <TableHeader>
          <TableRow>
            <TableHead>{t('common.encoding')}</TableHead>
            <TableHead>{t('common.name')}</TableHead>
            <TableHead>{t('common.type')}</TableHead>
            <TableHead>{t('common.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {warehouses.map((warehouse) => (
            <TableRow key={warehouse.id}>
              <TableCell className="mono">{warehouse.code}</TableCell>
              <TableCell>{warehouse.name}</TableCell>
              <TableCell>
                {warehouse.isTransit
                  ? t('inventory.warehouse.transit')
                  : t('inventory.warehouse.normal')}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-2">
                  {warehouse.isTransit ? (
                    <span className="status-msg">
                      {t('inventory.warehouse.system')}
                    </span>
                  ) : showDeletedWarehouses ? (
                    <Button
                      variant="secondary"
                      onClick={() => void onRestoreWarehouse(warehouse)}
                    >
                      {t('common.restore')}
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => startEditWarehouse(warehouse)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void onDeleteWarehouse(warehouse)}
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
      {!showDeletedWarehouses ? (
        <>
          <form className="form-grid mt-4" onSubmit={onCreateWarehouse}>
            <label>
              {t('common.encoding')}
              <Input
                name="whCode"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                name="whName"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">{t('inventory.warehouses.create')}</Button>
            </div>
          </form>
          {editingWhId ? (
            <form className="form-grid mt-4" onSubmit={onUpdateWarehouse}>
              <label>
                {t('common.encoding')}
                <Input
                  name="editWhCode"
                  value={editWhCode}
                  onChange={(e) => setEditWhCode(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('common.name')}
                <Input
                  name="editWhName"
                  value={editWhName}
                  onChange={(e) => setEditWhName(e.target.value)}
                  required
                />
              </label>
              <div className="form-actions">
                <Button type="submit">{t('inventory.warehouses.save')}</Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingWhId(null)}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
      <Pager
        page={warehousePage}
        totalPages={warehouseMeta?.totalPages ?? 1}
        total={warehouseMeta?.total ?? warehouses.length}
        busy={pageBusy}
        onChange={onLoadPage}
      />
    </div>
  );
}
