'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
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
import type { WarehouseBinDto, WarehouseDto } from '@silky/contracts';
import { inventoryApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type BinsPanelProps = {
  liveWarehouses: WarehouseDto[];
  binsByWarehouse: Record<string, WarehouseBinDto[]>;
  binWarehouseId: string;
  onBinWarehouseChange: (warehouseId: string) => void;
  onLoadBins: (warehouseId: string) => void;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function BinsPanel({
  liveWarehouses,
  binsByWarehouse,
  binWarehouseId,
  onBinWarehouseChange,
  onLoadBins,
  onMessage,
  onError,
}: BinsPanelProps) {
  const t = useT();
  const [binCode, setBinCode] = useState('');
  const [binName, setBinName] = useState('');

  const fulfillmentWarehouses = useMemo(
    () => liveWarehouses.filter((warehouse) => !warehouse.isTransit),
    [liveWarehouses],
  );

  async function onCreateBin(event: SubmitEvent) {
    event.preventDefault();
    onMessage(null);
    onError(null);
    if (!binWarehouseId) {
      onError(t('inventory.validation.selectWarehouse'));
      return;
    }
    const code = binCode.trim();
    if (!code) {
      onError(t('inventory.bins.codeRequired'));
      return;
    }
    try {
      await inventoryApi.createWarehouseBin(binWarehouseId, {
        code,
        name: binName.trim() || code,
      });
      setBinCode('');
      setBinName('');
      onMessage(t('inventory.bins.created'));
      onLoadBins(binWarehouseId);
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  return (
    <div className="panel">
      <h2>{t('inventory.bins.title')}</h2>
      <p className="status-msg mt-0">{t('inventory.bins.lede')}</p>
      <div className="form-grid mb-3">
        <label>
          {t('inventory.warehouse')}
          <NativeSelect
            name="binWarehouseId"
            className="w-full"
            value={binWarehouseId}
            onChange={(e) => onBinWarehouseChange(e.target.value)}
          >
            {fulfillmentWarehouses.map((warehouse) => (
              <NativeSelectOption key={warehouse.id} value={warehouse.id}>
                {warehouse.code} · {warehouse.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      </div>
      {(binsByWarehouse[binWarehouseId] ?? []).length === 0 ? (
        <p className="status-msg">{t('inventory.bins.empty')}</p>
      ) : (
        <Table className="table mb-3">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('inventory.bins.defaultCol')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(binsByWarehouse[binWarehouseId] ?? []).map((bin) => (
              <TableRow key={bin.id}>
                <TableCell className="mono">{bin.code}</TableCell>
                <TableCell>{bin.name}</TableCell>
                <TableCell>{bin.isDefault ? t('common.yes') : '—'}</TableCell>
                <TableCell>
                  {bin.isDefault ? (
                    '—'
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void (async () => {
                          try {
                            await inventoryApi.deleteWarehouseBin(
                              bin.warehouseId,
                              bin.id,
                            );
                            onMessage(
                              t('inventory.bins.deleted', { code: bin.code }),
                            );
                            onLoadBins(bin.warehouseId);
                          } catch (err) {
                            onError(formatPanelError(err, t));
                          }
                        })();
                      }}
                    >
                      {t('common.delete')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <form className="form-grid" onSubmit={onCreateBin}>
        <label>
          {t('common.encoding')}
          <Input
            name="binCode"
            value={binCode}
            onChange={(e) => setBinCode(e.target.value)}
            required
            maxLength={64}
          />
        </label>
        <label>
          {t('common.name')}
          <Input
            name="binName"
            value={binName}
            onChange={(e) => setBinName(e.target.value)}
            maxLength={200}
          />
        </label>
        <div className="form-actions">
          <Button type="submit">{t('inventory.bins.create')}</Button>
        </div>
      </form>
    </div>
  );
}
