'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
import {
  Button,
  Checkbox,
  Field,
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
import type {
  BomDto,
  ItemDto,
  MrpDemandNetRequirementLineDto,
  MrpNetRequirementLineDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { mrpApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type MrpPanelProps = {
  items: ItemDto[];
  warehouses: WarehouseDto[];
  activeBoms: BomDto[];
  vendors: VendorDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function MrpPanel({
  items,
  warehouses,
  activeBoms,
  vendors,
  onRefresh,
  onMessage,
  onError,
}: MrpPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [mrpBomId, setMrpBomId] = useState('');
  const [mrpWarehouseId, setMrpWarehouseId] = useState('');
  const [mrpQty, setMrpQty] = useState('1');
  const [mrpVendorId, setMrpVendorId] = useState('');
  const [mrpUnitPrice, setMrpUnitPrice] = useState('1');
  const [mrpLines, setMrpLines] = useState<MrpNetRequirementLineDto[]>([]);
  const [demandWarehouseId, setDemandWarehouseId] = useState('');
  const [demandIncludeWo, setDemandIncludeWo] = useState(true);
  const [demandIncludeSo, setDemandIncludeSo] = useState(true);
  const [demandVendorId, setDemandVendorId] = useState('');
  const [demandUnitPrice, setDemandUnitPrice] = useState('1');
  const [demandLines, setDemandLines] = useState<
    MrpDemandNetRequirementLineDto[]
  >([]);
  const [demandMeta, setDemandMeta] = useState<{
    workOrderCount: number;
    salesOrderCount: number;
  } | null>(null);

  const itemMap = useMemo(
    () => new Map(items.map((row) => [row.id, row])),
    [items],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((row) => !row.isTransit),
    [warehouses],
  );
  const mrpNetLines = useMemo(
    () => mrpLines.filter((line) => line.netQuantity > 1e-9),
    [mrpLines],
  );
  const mrpBuyLines = useMemo(
    () => mrpNetLines.filter((line) => !line.hasActiveBom),
    [mrpNetLines],
  );
  const mrpMakeLines = useMemo(
    () => mrpNetLines.filter((line) => line.hasActiveBom),
    [mrpNetLines],
  );
  const demandBuyLines = useMemo(
    () =>
      demandLines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ),
    [demandLines],
  );
  const demandMakeLines = useMemo(
    () =>
      demandLines.filter(
        (line) => line.netQuantity > 1e-9 && line.hasActiveBom,
      ),
    [demandLines],
  );

  async function onRunMrp(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('mrp-run');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.netRequirements({
        bomId: mrpBomId,
        quantity: Number(mrpQty),
        warehouseId: mrpWarehouseId,
      });
      setMrpLines(result.lines);
      onMessage(
        t('manufacturing.mrp.ranManual', {
          lines: result.lines.length,
          net: result.lines.filter((l) => l.netQuantity > 1e-9).length,
        }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateMrpPo() {
    if (!mrpVendorId) {
      onError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = mrpBuyLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(mrpUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      onError(t('manufacturing.mrp.noBuyableNet'));
      return;
    }
    setBusyId('mrp-po');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: mrpVendorId,
        warehouseId: mrpWarehouseId,
        lines,
      });
      const skipped = result.skippedMakePartItemIds?.length
        ? t('manufacturing.mrp.skippedMake', {
            n: result.skippedMakePartItemIds.length,
          })
        : '';
      onMessage(
        t('manufacturing.mrp.draftPoCreated', {
          number: result.purchaseOrder.number,
          skipped,
        }),
      );
      setMrpLines([]);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateMrpWo() {
    const lines = mrpMakeLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
    }));
    if (lines.length === 0) {
      onError(t('manufacturing.mrp.noMakeNet'));
      return;
    }
    setBusyId('mrp-wo');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.createWorkOrders({
        warehouseId: mrpWarehouseId,
        lines,
      });
      const skipped = result.skippedBuyPartItemIds?.length
        ? t('manufacturing.mrp.skippedBuy', {
            n: result.skippedBuyPartItemIds.length,
          })
        : '';
      onMessage(
        t('manufacturing.mrp.draftWoCreated', {
          n: result.workOrders.length,
          numbers: result.workOrders.map((wo) => wo.number).join(', '),
          skipped,
        }),
      );
      setMrpLines([]);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunDemandMrp(event: SubmitEvent) {
    event.preventDefault();
    if (!demandIncludeWo && !demandIncludeSo) {
      onError(t('manufacturing.mrp.selectSource'));
      return;
    }
    setBusyId('demand-mrp-run');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.demandNetRequirements({
        warehouseId: demandWarehouseId,
        includeWorkOrders: demandIncludeWo,
        includeSalesOrders: demandIncludeSo,
      });
      setDemandLines(result.lines);
      setDemandMeta({
        workOrderCount: result.workOrderCount,
        salesOrderCount: result.salesOrderCount,
      });
      const buyable = result.lines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ).length;
      const makeable = result.lines.filter(
        (line) => line.netQuantity > 1e-9 && line.hasActiveBom,
      ).length;
      onMessage(
        t('manufacturing.mrp.ranDemand', {
          wo: result.workOrderCount,
          so: result.salesOrderCount,
          lines: result.lines.length,
          buyable,
          makeable,
        }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateDemandMrpPo() {
    if (!demandVendorId) {
      onError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = demandBuyLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(demandUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      onError(t('manufacturing.mrp.noBuyableNet'));
      return;
    }
    setBusyId('demand-mrp-po');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: demandVendorId,
        warehouseId: demandWarehouseId,
        lines,
      });
      onMessage(
        t('manufacturing.mrp.demandDraftPoCreated', {
          number: result.purchaseOrder.number,
        }),
      );
      setDemandLines([]);
      setDemandMeta(null);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateDemandMrpWo() {
    const lines = demandMakeLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
    }));
    if (lines.length === 0) {
      onError(t('manufacturing.mrp.noMakeNet'));
      return;
    }
    setBusyId('demand-mrp-wo');
    onError(null);
    onMessage(null);
    try {
      const result = await mrpApi.createWorkOrders({
        warehouseId: demandWarehouseId,
        lines,
      });
      onMessage(
        t('manufacturing.mrp.demandDraftWoCreated', {
          n: result.workOrders.length,
          numbers: result.workOrders.map((wo) => wo.number).join(', '),
        }),
      );
      setDemandLines([]);
      setDemandMeta(null);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <div className="panel-toolbar">
        <h2>{t('manufacturing.mrp.title')}</h2>
      </div>
      <p className="panel-lede">{t('manufacturing.mrp.lede')}</p>
      <form className="flex flex-col gap-4" onSubmit={onRunMrp}>
        <div className="form-grid">
          <label>
            {t('manufacturing.mrp.activeBom')}
            <NativeSelect
              className="w-full"
              value={mrpBomId}
              onChange={(e) => setMrpBomId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('manufacturing.mrp.selectActiveBom')}
              </NativeSelectOption>
              {activeBoms.map((bom) => (
                <NativeSelectOption key={bom.id} value={bom.id}>
                  {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              className="w-full"
              value={mrpWarehouseId}
              onChange={(e) => setMrpWarehouseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">
                {t('inventory.validation.selectWarehouse')}
              </NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('manufacturing.mrp.demandQty')}
            <Input
              type="number"
              min="0.0001"
              step="any"
              value={mrpQty}
              onChange={(e) => setMrpQty(e.target.value)}
              required
            />
          </label>
        </div>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'mrp-run'}>
            {t('manufacturing.mrp.runManual')}
          </Button>
        </div>
      </form>

      {mrpLines.length > 0 ? (
        <>
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.gross')}
                </TableHead>
                <TableHead className="num">{t('inventory.available')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.openPo')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.openWo')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.net')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mrpLines.map((line) => (
                <TableRow key={line.itemId}>
                  <TableCell>
                    {line.sku} · {line.name}
                  </TableCell>
                  <TableCell>
                    {line.hasActiveBom
                      ? t('manufacturing.mrp.make')
                      : t('manufacturing.mrp.buy')}
                  </TableCell>
                  <TableCell className="num">{line.grossQuantity}</TableCell>
                  <TableCell className="num">{line.availableQuantity}</TableCell>
                  <TableCell className="num">
                    {line.openPurchaseQuantity}
                  </TableCell>
                  <TableCell className="num">
                    {line.openWorkOrderQuantity}
                  </TableCell>
                  <TableCell className="num">{line.netQuantity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-grid">
            <label>
              {t('inventory.vendor')}
              <NativeSelect
                className="w-full"
                value={mrpVendorId}
                onChange={(e) => setMrpVendorId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t('manufacturing.mrp.selectVendor')}
                </NativeSelectOption>
                {vendors.map((vendor) => (
                  <NativeSelectOption key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('manufacturing.mrp.unitPrice')}
              <Input
                type="number"
                min="0"
                step="any"
                value={mrpUnitPrice}
                onChange={(e) => setMrpUnitPrice(e.target.value)}
              />
            </label>
            <div className="form-actions col-span-full">
              <Button
                type="button"
                disabled={busyId === 'mrp-po' || mrpBuyLines.length === 0}
                onClick={() => void onCreateMrpPo()}
              >
                {t('manufacturing.mrp.createDraftPo', {
                  n: mrpBuyLines.length,
                })}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busyId === 'mrp-wo' || mrpMakeLines.length === 0}
                onClick={() => void onCreateMrpWo()}
              >
                {t('manufacturing.mrp.createDraftWo', {
                  n: mrpMakeLines.length,
                })}
              </Button>
            </div>
          </div>
        </>
      ) : null}

      <div className="mt-2 flex flex-col gap-3 border-t border-border pt-4">
        <h3 className="m-0 text-sm font-medium">
          {t('manufacturing.mrp.demandDrivenTitle')}
        </h3>
        <form className="flex flex-col gap-4" onSubmit={onRunDemandMrp}>
          <div className="form-grid">
            <label>
              {t('inventory.warehouse')}
              <NativeSelect
                className="w-full"
                value={demandWarehouseId}
                onChange={(e) => setDemandWarehouseId(e.target.value)}
                required
              >
                <NativeSelectOption value="">
                  {t('inventory.validation.selectWarehouse')}
                </NativeSelectOption>
                {fulfillmentWarehouses.map((wh) => (
                  <NativeSelectOption key={wh.id} value={wh.id}>
                    {wh.code} · {wh.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <Field
              orientation="horizontal"
              className="w-auto items-center gap-2"
            >
              <Checkbox
                id="demand-include-wo"
                checked={demandIncludeWo}
                onCheckedChange={(checked) =>
                  setDemandIncludeWo(checked === true)
                }
              />
              <FieldLabel htmlFor="demand-include-wo">
                {t('manufacturing.mrp.includeOpenWo')}
              </FieldLabel>
            </Field>
            <Field
              orientation="horizontal"
              className="w-auto items-center gap-2"
            >
              <Checkbox
                id="demand-include-so"
                checked={demandIncludeSo}
                onCheckedChange={(checked) =>
                  setDemandIncludeSo(checked === true)
                }
              />
              <FieldLabel htmlFor="demand-include-so">
                {t('manufacturing.mrp.includeOpenSo')}
              </FieldLabel>
            </Field>
          </div>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'demand-mrp-run'}>
              {t('manufacturing.mrp.runDemand')}
            </Button>
          </div>
        </form>
      </div>

      {demandLines.length > 0 ? (
        <>
          {demandMeta ? (
            <p className="status-msg mb-2">
              {t('manufacturing.mrp.demandSourceMeta', {
                wo: demandMeta.workOrderCount,
                so: demandMeta.salesOrderCount,
              })}
            </p>
          ) : null}
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.item')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.gross')}
                </TableHead>
                <TableHead className="num">{t('inventory.available')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.openPo')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.openWo')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.mrp.net')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {demandLines.map((line) => (
                <TableRow key={line.itemId}>
                  <TableCell>
                    {line.sku} · {line.name}
                  </TableCell>
                  <TableCell>
                    {line.hasActiveBom
                      ? t('manufacturing.mrp.make')
                      : t('manufacturing.mrp.buy')}
                  </TableCell>
                  <TableCell className="num">{line.grossQuantity}</TableCell>
                  <TableCell className="num">{line.availableQuantity}</TableCell>
                  <TableCell className="num">
                    {line.openPurchaseQuantity}
                  </TableCell>
                  <TableCell className="num">
                    {line.openWorkOrderQuantity}
                  </TableCell>
                  <TableCell className="num">{line.netQuantity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="form-grid">
            <label>
              {t('inventory.vendor')}
              <NativeSelect
                className="w-full"
                value={demandVendorId}
                onChange={(e) => setDemandVendorId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t('manufacturing.mrp.selectVendor')}
                </NativeSelectOption>
                {vendors.map((vendor) => (
                  <NativeSelectOption key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('manufacturing.mrp.unitPrice')}
              <Input
                type="number"
                min="0"
                step="any"
                value={demandUnitPrice}
                onChange={(e) => setDemandUnitPrice(e.target.value)}
              />
            </label>
            <div className="form-actions col-span-full">
              <Button
                type="button"
                disabled={
                  busyId === 'demand-mrp-po' || demandBuyLines.length === 0
                }
                onClick={() => void onCreateDemandMrpPo()}
              >
                {t('manufacturing.mrp.createDemandDraftPo', {
                  n: demandBuyLines.length,
                })}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={
                  busyId === 'demand-mrp-wo' || demandMakeLines.length === 0
                }
                onClick={() => void onCreateDemandMrpWo()}
              >
                {t('manufacturing.mrp.createDemandDraftWo', {
                  n: demandMakeLines.length,
                })}
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
