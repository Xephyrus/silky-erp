'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { BomExplosionMode, WorkOrderStatus } from '@silky/common';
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
  WorkOrderDto,
} from '@silky/contracts';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import {
  ApiError,
  bomApi,
  inventoryApi,
  mrpApi,
  purchaseApi,
  workOrderApi,
} from '../../lib/api';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要制造相关权限）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

type BomLineDraft = { componentItemId: string; quantity: string };

export function ManufacturingPanel() {
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bomCode, setBomCode] = useState('');
  const [bomName, setBomName] = useState('');
  const [bomItemId, setBomItemId] = useState('');
  const [bomOutputQty, setBomOutputQty] = useState('1');
  const [bomActive, setBomActive] = useState(true);
  const [bomExplosionMode, setBomExplosionMode] = useState<BomExplosionMode>(
    BomExplosionMode.LEAF,
  );
  const [bomLines, setBomLines] = useState<BomLineDraft[]>([
    { componentItemId: '', quantity: '1' },
  ]);
  const [editingBomId, setEditingBomId] = useState<string | null>(null);

  const [woBomId, setWoBomId] = useState('');
  const [woWarehouseId, setWoWarehouseId] = useState('');
  const [woPlannedQty, setWoPlannedQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  const [completeQtyById, setCompleteQtyById] = useState<Record<string, string>>({});

  const [vendors, setVendors] = useState<VendorDto[]>([]);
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

  const itemMap = useMemo(() => new Map(items.map((row) => [row.id, row])), [items]);
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((row) => [row.id, row])),
    [warehouses],
  );
  const activeBoms = useMemo(() => boms.filter((row) => row.isActive), [boms]);
  const itemsWithActiveBom = useMemo(
    () => new Set(activeBoms.map((row) => row.itemId)),
    [activeBoms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((row) => !row.isTransit),
    [warehouses],
  );
  const mrpNetLines = useMemo(
    () => mrpLines.filter((line) => line.netQuantity > 1e-9),
    [mrpLines],
  );
  const demandBuyLines = useMemo(
    () =>
      demandLines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ),
    [demandLines],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses, nextBoms, pagedWo, nextVendors] =
        await Promise.all([
          inventoryApi.listItems(),
          inventoryApi.listWarehouses(),
          bomApi.list(),
          workOrderApi.list({ pageSize: 100 }),
          purchaseApi.listVendors(),
        ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setBoms(nextBoms);
      setWorkOrders(pagedWo.items);
      setVendors(nextVendors);
      setHasLoaded(true);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function resetBomForm() {
    setBomCode('');
    setBomName('');
    setBomItemId('');
    setBomOutputQty('1');
    setBomActive(true);
    setBomExplosionMode(BomExplosionMode.LEAF);
    setBomLines([{ componentItemId: '', quantity: '1' }]);
    setEditingBomId(null);
  }

  function startEditBom(row: BomDto) {
    setEditingBomId(row.id);
    setBomCode(row.code);
    setBomName(row.name);
    setBomItemId(row.itemId);
    setBomOutputQty(String(row.outputQuantity));
    setBomActive(row.isActive);
    setBomExplosionMode(row.explosionMode ?? BomExplosionMode.LEAF);
    setBomLines(
      row.lines.map((line) => ({
        componentItemId: line.componentItemId,
        quantity: String(line.quantity),
      })),
    );
  }

  async function onSubmitBom(event: SubmitEvent) {
    event.preventDefault();
    setBusyId(editingBomId ? `bom-edit-${editingBomId}` : 'create-bom');
    setError(null);
    setMessage(null);
    try {
      const lines = bomLines
        .filter((line) => line.componentItemId && line.quantity)
        .map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        }));
      const body = {
        code: bomCode.trim(),
        name: bomName.trim(),
        itemId: bomItemId,
        outputQuantity: Number(bomOutputQty),
        isActive: bomActive,
        explosionMode: bomExplosionMode,
        lines,
      };
      if (editingBomId) {
        await bomApi.update(editingBomId, body);
        setMessage('BOM 已更新');
      } else {
        await bomApi.create(body);
        setMessage('BOM 已创建');
      }
      resetBomForm();
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteBom(row: BomDto) {
    if (!window.confirm(`确认删除 BOM ${row.code}？`)) return;
    setBusyId(`bom-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await bomApi.delete(row.id);
      setMessage(`BOM ${row.code} 已删除`);
      if (editingBomId === row.id) resetBomForm();
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onSubmitWorkOrder(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-wo');
    setError(null);
    setMessage(null);
    try {
      const created = await workOrderApi.create({
        bomId: woBomId,
        warehouseId: woWarehouseId,
        plannedQuantity: Number(woPlannedQty),
        notes: woNotes.trim() || undefined,
      });
      setMessage(`工单 ${created.number} 已创建`);
      setWoBomId('');
      setWoPlannedQty('1');
      setWoNotes('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunMrp(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('mrp-run');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.netRequirements({
        bomId: mrpBomId,
        quantity: Number(mrpQty),
        warehouseId: mrpWarehouseId,
      });
      setMrpLines(result.lines);
      setMessage(
        `MRP 已运行：${result.lines.length} 个叶子件，净需求 ${result.lines.filter((l) => l.netQuantity > 1e-9).length} 行`,
      );
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateMrpPo() {
    if (!mrpVendorId) {
      setError('请选择供应商');
      return;
    }
    const lines = mrpNetLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(mrpUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError('没有净需求可采购');
      return;
    }
    setBusyId('mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: mrpVendorId,
        lines,
      });
      const skipped = result.skippedMakePartItemIds?.length
        ? `（已跳过 ${result.skippedMakePartItemIds.length} 个自制件）`
        : '';
      setMessage(`已创建 DRAFT 采购单 ${result.purchaseOrder.number}${skipped}`);
      setMrpLines([]);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunDemandMrp(event: SubmitEvent) {
    event.preventDefault();
    if (!demandIncludeWo && !demandIncludeSo) {
      setError('请至少勾选工单或销售单来源');
      return;
    }
    setBusyId('demand-mrp-run');
    setError(null);
    setMessage(null);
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
      setMessage(
        `需求 MRP：WO ${result.workOrderCount} / SO ${result.salesOrderCount}，${result.lines.length} 行毛需求，可外购净需求 ${buyable} 行`,
      );
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateDemandMrpPo() {
    if (!demandVendorId) {
      setError('请选择供应商');
      return;
    }
    const lines = demandBuyLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(demandUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError('没有可外购净需求（自制中间件请开子工单）');
      return;
    }
    setBusyId('demand-mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: demandVendorId,
        lines,
      });
      setMessage(`已创建 DRAFT 采购单 ${result.purchaseOrder.number}`);
      setDemandLines([]);
      setDemandMeta(null);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runWoAction(
    id: string,
    action: 'submit' | 'issue' | 'complete' | 'cancel' | 'delete',
    wo?: WorkOrderDto,
  ) {
    setBusyId(`${action}-${id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'submit') {
        const updated = await workOrderApi.submit(id);
        setMessage(`${updated.number} 已提交审批`);
      } else if (action === 'issue') {
        if (!wo) throw new Error('缺少工单');
        const lines = wo.lines
          .map((line) => ({
            workOrderLineId: line.id,
            quantity: Math.round((line.requiredQuantity - line.issuedQuantity) * 10000) / 10000,
          }))
          .filter((line) => line.quantity > 0);
        if (lines.length === 0) {
          throw new Error('没有可领料数量');
        }
        const updated = await workOrderApi.issue(id, { lines });
        setMessage(`${updated.number} 已领料`);
      } else if (action === 'complete') {
        const raw = completeQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error('请填写正数完工数量');
        }
        const updated = await workOrderApi.complete(id, { quantity });
        setMessage(`${updated.number} 已完工 ${quantity}`);
        setCompleteQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'cancel') {
        if (!window.confirm('确认取消该工单？')) return;
        const updated = await workOrderApi.cancel(id);
        setMessage(`${updated.number} 已取消`);
      } else {
        if (!window.confirm('确认删除草稿工单？')) return;
        await workOrderApi.delete(id);
        setMessage('草稿工单已删除');
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>制造</h1>
            <p className="lede">
              多层 BOM（叶子压平或中间件停靠）、工单与简易 MRP（Phase-lite）。
            </p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading="加载制造…" />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>制造</h1>
          <p className="lede">
            多层 BOM：默认压平叶子领料；可选 STOP_AT_MAKE
            停在有活动 BOM 的中间件（需先子工单完工入库）；简易 MRP
            净需求可生成 DRAFT PO。不做工艺路线、中间件库存净算、倒冲与在制总账。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? '加载制造…' : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>BOM</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitBom}>
          <label>
            编码
            <Input
              className="field"
              value={bomCode}
              onChange={(e) => setBomCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input
              className="field"
              value={bomName}
              onChange={(e) => setBomName(e.target.value)}
              required
            />
          </label>
          <label>
            成品
            <NativeSelect
              className="w-full"
              value={bomItemId}
              onChange={(e) => setBomItemId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择成品</NativeSelectOption>
              {items.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            产出数量
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={bomOutputQty}
              onChange={(e) => setBomOutputQty(e.target.value)}
              required
            />
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="bom-active"
              checked={bomActive}
              onCheckedChange={(checked) => setBomActive(checked === true)}
            />
            <FieldLabel htmlFor="bom-active">设为该成品的活动 BOM</FieldLabel>
          </Field>
          <label>
            展开方式
            <NativeSelect
              className="w-full"
              value={bomExplosionMode}
              onChange={(e) =>
                setBomExplosionMode(e.target.value as BomExplosionMode)
              }
            >
              <NativeSelectOption value={BomExplosionMode.LEAF}>
                LEAF · 压平到叶子件
              </NativeSelectOption>
              <NativeSelectOption value={BomExplosionMode.STOP_AT_MAKE}>
                STOP_AT_MAKE · 停在中间件库存
              </NativeSelectOption>
            </NativeSelect>
          </label>

          <div className="col-span-full space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">
                组件行（可选已有活动 BOM 的物料作中间件）
              </h3>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setBomLines((prev) => [
                    ...prev,
                    { componentItemId: '', quantity: '1' },
                  ])
                }
              >
                加行
              </Button>
            </div>
            {bomLines.map((line, index) => (
              <div key={index} className="form-grid">
                <label>
                  组件
                  <NativeSelect
                    className="w-full"
                    value={line.componentItemId}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, componentItemId: e.target.value }
                            : row,
                        ),
                      )
                    }
                    required
                  >
                    <NativeSelectOption value="">选择组件</NativeSelectOption>
                    {items
                      .filter((item) => item.id !== bomItemId)
                      .map((item) => (
                        <NativeSelectOption key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                          {itemsWithActiveBom.has(item.id) ? '（有 BOM）' : ''}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </label>
                <label>
                  用量
                  <Input
                    className="field"
                    type="number"
                    min="0.0001"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, quantity: e.target.value } : row,
                        ),
                      )
                    }
                    required
                  />
                </label>
                <div className="form-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={bomLines.length <= 1}
                    onClick={() =>
                      setBomLines((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    删行
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="form-actions col-span-full">
            <Button
              type="submit"
              disabled={
                busyId === 'create-bom' ||
                (editingBomId != null && busyId === `bom-edit-${editingBomId}`)
              }
            >
              {editingBomId ? '保存 BOM' : '新建 BOM'}
            </Button>
            {editingBomId ? (
              <Button type="button" variant="secondary" onClick={resetBomForm}>
                取消编辑
              </Button>
            ) : null}
          </div>
        </form>

        {loading && !boms.length ? (
          <TableSkeleton />
        ) : boms.length === 0 ? (
          <p className="status-msg">暂无 BOM</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>成品</TableHead>
                <TableHead className="num">产出</TableHead>
                <TableHead>展开</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>组件</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {boms.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {itemMap.get(row.itemId)?.sku ?? row.itemId}
                  </TableCell>
                  <TableCell className="num">{row.outputQuantity}</TableCell>
                  <TableCell>
                    {row.explosionMode === BomExplosionMode.STOP_AT_MAKE
                      ? 'STOP_AT_MAKE'
                      : 'LEAF'}
                  </TableCell>
                  <TableCell>
                    {row.isActive ? (
                      <StatusBadge status="ACTIVE" />
                    ) : (
                      <StatusBadge status="INACTIVE" />
                    )}
                  </TableCell>
                  <TableCell>
                    {row.lines
                      .map(
                        (line) =>
                          `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId}×${line.quantity}`,
                      )
                      .join('，')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId != null}
                        onClick={() => startEditBom(row)}
                      >
                        编辑
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `bom-del-${row.id}`}
                        onClick={() => void onDeleteBom(row)}
                      >
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>简易 MRP</h2>
        </div>
        <p className="status-msg mb-3">
          手工：按活动 BOM 展开毛需求；或按仓汇总开放工单剩余领料 / 开放销售单未发量（有
          BOM 则展开）。均扣减仓内可用与在途 PO（不含 DRAFT）。有活动 BOM
          的自制件生成采购单时会跳过。
        </p>
        <form className="form-grid mb-4" onSubmit={onRunMrp}>
          <label>
            活动 BOM
            <NativeSelect
              className="w-full"
              value={mrpBomId}
              onChange={(e) => setMrpBomId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择活动 BOM</NativeSelectOption>
              {activeBoms.map((bom) => (
                <NativeSelectOption key={bom.id} value={bom.id}>
                  {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            仓库
            <NativeSelect
              className="w-full"
              value={mrpWarehouseId}
              onChange={(e) => setMrpWarehouseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择仓库</NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            需求数量
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={mrpQty}
              onChange={(e) => setMrpQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'mrp-run'}>
              手工运行 MRP
            </Button>
          </div>
        </form>

        {mrpLines.length > 0 ? (
          <>
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead className="num">毛需求</TableHead>
                  <TableHead className="num">可用</TableHead>
                  <TableHead className="num">在途 PO</TableHead>
                  <TableHead className="num">净需求</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mrpLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                供应商
                <NativeSelect
                  className="w-full"
                  value={mrpVendorId}
                  onChange={(e) => setMrpVendorId(e.target.value)}
                >
                  <NativeSelectOption value="">选择供应商</NativeSelectOption>
                  {vendors.map((vendor) => (
                    <NativeSelectOption key={vendor.id} value={vendor.id}>
                      {vendor.code} · {vendor.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label>
                统一单价
                <Input
                  className="field"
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
                  disabled={busyId === 'mrp-po' || mrpNetLines.length === 0}
                  onClick={() => void onCreateMrpPo()}
                >
                  生成 DRAFT PO（{mrpNetLines.length} 行净需求）
                </Button>
              </div>
            </div>
          </>
        ) : null}

        <h3 className="mb-2 mt-6 text-sm font-medium">按仓需求驱动</h3>
        <form className="form-grid mb-4" onSubmit={onRunDemandMrp}>
          <label>
            仓库
            <NativeSelect
              className="w-full"
              value={demandWarehouseId}
              onChange={(e) => setDemandWarehouseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择仓库</NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-wo"
              checked={demandIncludeWo}
              onCheckedChange={(checked) => setDemandIncludeWo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-wo">
              开放工单（RELEASED / IN_PROGRESS）
            </FieldLabel>
          </Field>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-so"
              checked={demandIncludeSo}
              onCheckedChange={(checked) => setDemandIncludeSo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-so">
              开放销售单（CONFIRMED / 部分出货）
            </FieldLabel>
          </Field>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'demand-mrp-run'}>
              运行需求 MRP
            </Button>
          </div>
        </form>

        {demandLines.length > 0 ? (
          <>
            {demandMeta ? (
              <p className="status-msg mb-2">
                来源：工单 {demandMeta.workOrderCount} · 销售单{' '}
                {demandMeta.salesOrderCount}（WO+SO 毛需求直接相加，无钉扎）
              </p>
            ) : null}
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>物料</TableHead>
                  <TableHead>类型</TableHead>
                  <TableHead className="num">毛需求</TableHead>
                  <TableHead className="num">可用</TableHead>
                  <TableHead className="num">在途 PO</TableHead>
                  <TableHead className="num">净需求</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {demandLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell>
                      {line.hasActiveBom ? '自制' : '外购'}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                供应商
                <NativeSelect
                  className="w-full"
                  value={demandVendorId}
                  onChange={(e) => setDemandVendorId(e.target.value)}
                >
                  <NativeSelectOption value="">选择供应商</NativeSelectOption>
                  {vendors.map((vendor) => (
                    <NativeSelectOption key={vendor.id} value={vendor.id}>
                      {vendor.code} · {vendor.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label>
                统一单价
                <Input
                  className="field"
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
                  生成 DRAFT PO（{demandBuyLines.length} 行可外购）
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>工单</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitWorkOrder}>
          <label>
            BOM
            <NativeSelect
              className="w-full"
              value={woBomId}
              onChange={(e) => setWoBomId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择活动 BOM</NativeSelectOption>
              {activeBoms.map((bom) => (
                <NativeSelectOption key={bom.id} value={bom.id}>
                  {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            仓库
            <NativeSelect
              className="w-full"
              value={woWarehouseId}
              onChange={(e) => setWoWarehouseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择仓库</NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            计划产量
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={woPlannedQty}
              onChange={(e) => setWoPlannedQty(e.target.value)}
              required
            />
          </label>
          <label>
            备注
            <Input
              className="field"
              value={woNotes}
              onChange={(e) => setWoNotes(e.target.value)}
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'create-wo'}>
              新建工单
            </Button>
          </div>
        </form>

        {loading && !workOrders.length ? (
          <TableSkeleton />
        ) : workOrders.length === 0 ? (
          <p className="status-msg">暂无工单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>成品</TableHead>
                <TableHead>仓库</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">计划</TableHead>
                <TableHead className="num">完工</TableHead>
                <TableHead>组件领料</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workOrders.map((wo) => {
                const canIssue =
                  wo.status === WorkOrderStatus.RELEASED ||
                  wo.status === WorkOrderStatus.IN_PROGRESS;
                const canComplete = canIssue;
                const remaining = Math.round(
                  (wo.plannedQuantity - wo.completedQuantity) * 10000,
                ) / 10000;
                return (
                  <TableRow key={wo.id}>
                    <TableCell>{wo.number}</TableCell>
                    <TableCell>
                      {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                    </TableCell>
                    <TableCell>
                      {warehouseMap.get(wo.warehouseId)?.code ?? wo.warehouseId}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={wo.status} />
                    </TableCell>
                    <TableCell className="num">{wo.plannedQuantity}</TableCell>
                    <TableCell className="num">{wo.completedQuantity}</TableCell>
                    <TableCell>
                      {wo.lines
                        .map(
                          (line) =>
                            `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} ${line.issuedQuantity}/${line.requiredQuantity}`,
                        )
                        .join('；')}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          {wo.status === WorkOrderStatus.DRAFT ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `submit-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'submit')}
                              >
                                提交审批
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `cancel-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'cancel')}
                              >
                                取消
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `delete-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'delete')}
                              >
                                删除
                              </Button>
                            </>
                          ) : null}
                          {wo.status === WorkOrderStatus.PENDING_APPROVAL ||
                          wo.status === WorkOrderStatus.RELEASED ? (
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'cancel')}
                            >
                              取消
                            </Button>
                          ) : null}
                          {canIssue ? (
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `issue-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'issue', wo)}
                            >
                              领剩余料
                            </Button>
                          ) : null}
                        </div>
                        {canComplete && remaining > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              className="field w-28"
                              type="number"
                              min="0.0001"
                              step="any"
                              placeholder={`≤${remaining}`}
                              value={completeQtyById[wo.id] ?? ''}
                              onChange={(e) =>
                                setCompleteQtyById((prev) => ({
                                  ...prev,
                                  [wo.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              type="button"
                              disabled={busyId === `complete-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'complete')}
                            >
                              完工
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
