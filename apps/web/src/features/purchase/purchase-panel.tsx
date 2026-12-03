'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@silky/ui';
import type {
  ItemDto,
  PageMeta,
  PurchaseOrderDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import { ApiError, inventoryApi, purchaseApi } from '../../lib/api';

const PO_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;

type DraftLine = {
  key: string;
  itemId: string;
  quantity: string;
  unitPrice: string;
};

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

function newDraftLine(itemId: string): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '10',
    unitPrice: '12.5',
  };
}

export function PurchasePanel() {
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');

  const [vendorCode, setVendorCode] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editVendorCode, setEditVendorCode] = useState('');
  const [editVendorName, setEditVendorName] = useState('');

  const [poVendorId, setPoVendorId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editVendorId, setEditVendorId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextVendors, nextItems, nextWarehouses, pagedOrders] = await Promise.all([
        purchaseApi.listVendors(),
        inventoryApi.listItems(),
        inventoryApi.listWarehouses(),
        purchaseApi.listOrders({
          page: orderPage,
          pageSize: 20,
          status: orderStatus || undefined,
        }),
      ]);
      setVendors(nextVendors);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      if (!poVendorId && nextVendors[0]) setPoVendorId(nextVendors[0].id);
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      if (!receiveWarehouseId && nextWarehouses[0]) setReceiveWarehouseId(nextWarehouses[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [orderPage, orderStatus, poVendorId, receiveWarehouseId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function startEditVendor(vendor: VendorDto) {
    setEditingVendorId(vendor.id);
    setEditVendorCode(vendor.code);
    setEditVendorName(vendor.name);
  }

  function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setDraftLines((prev) => [...prev, newDraftLine(itemId)]);
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  function startReceive(order: PurchaseOrderDto) {
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      const remaining = Math.max(0, line.quantity - line.receivedQuantity);
      qtys[line.id] = String(remaining);
    }
    setReceivingOrderId(order.id);
    setReceiveQtys(qtys);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startEditOrder(order: PurchaseOrderDto) {
    setEditingOrderId(order.id);
    setEditVendorId(order.vendorId);
    setEditLines(
      order.lines.map((line) => ({
        key: line.id,
        itemId: line.itemId,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setReceivingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function updateEditLine(key: string, patch: Partial<DraftLine>) {
    setEditLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addEditLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setEditLines((prev) => [...prev, newDraftLine(itemId)]);
  }

  function removeEditLine(key: string) {
    setEditLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  async function onCreateVendor(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.createVendor({
        code: vendorCode.trim(),
        name: vendorName.trim(),
      });
      setVendorCode('');
      setVendorName('');
      setMessage('供应商已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateVendor(event: FormEvent) {
    event.preventDefault();
    if (!editingVendorId) return;
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.updateVendor(editingVendorId, {
        code: editVendorCode.trim(),
        name: editVendorName.trim(),
      });
      setEditingVendorId(null);
      setMessage('供应商已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateOrder(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = draftLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError('请至少填写一行有效物料与正数数量');
      return;
    }
    try {
      await purchaseApi.createOrder({
        vendorId: poVendorId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      setMessage('采购单已创建（DRAFT）');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function runOrderAction(order: PurchaseOrderDto, action: 'submit' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(`确认删除草稿 ${order.number}？`);
      if (!ok) return;
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await purchaseApi.submitOrder(order.id);
        setMessage(`${order.number} 已提交`);
      } else if (action === 'cancel') {
        await purchaseApi.cancelOrder(order.id);
        setMessage(`${order.number} 已取消`);
      } else {
        await purchaseApi.deleteOrder(order.id);
        setMessage(`${order.number} 已删除`);
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateOrder(event: FormEvent) {
    event.preventDefault();
    if (!editingOrderId) return;
    const lines = editLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError('请至少填写一行有效物料与正数数量');
      return;
    }
    setBusyId(editingOrderId);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.updateOrder(editingOrderId, {
        vendorId: editVendorId,
        lines,
      });
      setEditingOrderId(null);
      setEditLines([]);
      setMessage(`${updated.number} 草稿已更新`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmReceive(event: FormEvent) {
    event.preventDefault();
    if (!receivingOrderId) return;
    const order = orders.find((row) => row.id === receivingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(receiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的收货数量');
      return;
    }
    if (!receiveWarehouseId) {
      setError('请选择收货仓库');
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.receiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setReceivingOrderId(null);
      setReceiveQtys({});
      setMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? `${order.number} 部分收货`
          : `${order.number} 已收货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const receivingOrder = orders.find((order) => order.id === receivingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;

  return (
    <div className="page">
      <h1>采购</h1>
      <p>多行草稿采购单可编辑明细；提交后可按行数量部分收货入库。</p>
      {error ? <p className="status-msg error">{error}</p> : null}
      {message ? <p className="status-msg">{message}</p> : null}

      <div className="panel">
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>供应商</h2>
        <table className="table">
          <thead>
            <tr>
              <th>编码</th>
              <th>名称</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {vendors.map((vendor) => (
              <tr key={vendor.id}>
                <td className="mono">{vendor.code}</td>
                <td>{vendor.name}</td>
                <td>
                  <Button variant="secondary" onClick={() => startEditVendor(vendor)}>
                    编辑
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form className="form-grid" style={{ marginTop: '1rem' }} onSubmit={onCreateVendor}>
          <label>
            编码
            <input
              className="field"
              value={vendorCode}
              onChange={(e) => setVendorCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
              className="field"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建供应商</Button>
          </div>
        </form>
        {editingVendorId ? (
          <form className="form-grid" style={{ marginTop: '1rem' }} onSubmit={onUpdateVendor}>
            <label>
              编码
              <input
                className="field"
                value={editVendorCode}
                onChange={(e) => setEditVendorCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editVendorName}
                onChange={(e) => setEditVendorName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存供应商</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingVendorId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="panel">
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>新建采购单</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            供应商
            <select
              className="field"
              value={poVendorId}
              onChange={(e) => setPoVendorId(e.target.value)}
              required
            >
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </option>
              ))}
            </select>
          </label>
          <table className="table" style={{ marginTop: '0.75rem' }}>
            <thead>
              <tr>
                <th>物料</th>
                <th>数量</th>
                <th>单价</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {draftLines.map((line) => (
                <tr key={line.key}>
                  <td>
                    <select
                      className="field"
                      value={line.itemId}
                      onChange={(e) => updateDraftLine(line.key, { itemId: e.target.value })}
                      required
                    >
                      {activeItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="field"
                      value={line.quantity}
                      onChange={(e) => updateDraftLine(line.key, { quantity: e.target.value })}
                      required
                    />
                  </td>
                  <td>
                    <input
                      className="field"
                      value={line.unitPrice}
                      onChange={(e) => updateDraftLine(line.key, { unitPrice: e.target.value })}
                      required
                    />
                  </td>
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={draftLines.length <= 1}
                      onClick={() => removeDraftLine(line.key)}
                    >
                      删除行
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={addDraftLine}>
              添加行
            </Button>
            <Button type="submit">创建草稿</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            marginBottom: '0.75rem',
            alignItems: 'end',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>采购单</h2>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ minWidth: 160 }}>
              状态
              <select
                className="field"
                value={orderStatus}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderStatus(e.target.value);
                }}
              >
                <option value="">全部</option>
                {PO_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ minWidth: 220 }}>
              收货仓库
              <select
                className="field"
                value={receiveWarehouseId}
                onChange={(e) => setReceiveWarehouseId(e.target.value)}
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : orders.length === 0 ? (
          <p className="status-msg">暂无采购单</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>供应商</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const vendor = vendorMap.get(order.vendorId);
                const lineSummary = order.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.receivedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canSubmit = order.status === 'DRAFT';
                const canEdit = order.status === 'DRAFT';
                const canCancel = order.status === 'DRAFT' || order.status === 'SUBMITTED';
                const canReceive =
                  order.status === 'SUBMITTED' || order.status === 'PARTIALLY_RECEIVED';
                return (
                  <tr key={order.id}>
                    <td className="mono">{order.number}</td>
                    <td>{vendor ? `${vendor.code}` : order.vendorId.slice(0, 8)}</td>
                    <td className="mono">{order.status}</td>
                    <td>{lineSummary || '—'}</td>
                    <td>
                      <div className="form-actions">
                        {canEdit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => startEditOrder(order)}
                          >
                            编辑
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'delete')}
                          >
                            删除
                          </Button>
                        ) : null}
                        {canSubmit ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'submit')}
                          >
                            提交
                          </Button>
                        ) : null}
                        {canReceive ? (
                          <Button
                            disabled={busyId === order.id || !receiveWarehouseId}
                            onClick={() => startReceive(order)}
                          >
                            收货
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            variant="destructive"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'cancel')}
                          >
                            取消
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {orderMeta ? (
          <div className="form-actions" style={{ marginTop: '0.75rem', alignItems: 'center' }}>
            <span className="status-msg">
              第 {orderMeta.page}/{orderMeta.totalPages} 页 · 共 {orderMeta.total} 单
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage <= 1 || loading}
              onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={orderPage >= orderMeta.totalPages || loading}
              onClick={() => setOrderPage((p) => p + 1)}
            >
              下一页
            </Button>
          </div>
        ) : null}

        {editingOrder ? (
          <form onSubmit={(e) => void onUpdateOrder(e)} style={{ marginTop: '1rem' }}>
            <h3>
              编辑草稿 — <span className="mono">{editingOrder.number}</span>
            </h3>
            <label>
              供应商
              <select
                className="field"
                value={editVendorId}
                onChange={(e) => setEditVendorId(e.target.value)}
                required
              >
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.code} · {vendor.name}
                  </option>
                ))}
              </select>
            </label>
            <table className="table" style={{ marginTop: '0.75rem' }}>
              <thead>
                <tr>
                  <th>物料</th>
                  <th>数量</th>
                  <th>单价</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {editLines.map((line) => (
                  <tr key={line.key}>
                    <td>
                      <select
                        className="field"
                        value={line.itemId}
                        onChange={(e) => updateEditLine(line.key, { itemId: e.target.value })}
                        required
                      >
                        {activeItems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.sku} · {item.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="field"
                        value={line.quantity}
                        onChange={(e) => updateEditLine(line.key, { quantity: e.target.value })}
                        required
                      />
                    </td>
                    <td>
                      <input
                        className="field"
                        value={line.unitPrice}
                        onChange={(e) => updateEditLine(line.key, { unitPrice: e.target.value })}
                        required
                      />
                    </td>
                    <td>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={editLines.length <= 1}
                        onClick={() => removeEditLine(line.key)}
                      >
                        删除行
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={addEditLine}>
                添加行
              </Button>
              <Button type="submit" disabled={busyId === editingOrder.id}>
                {busyId === editingOrder.id ? '保存中…' : '保存草稿'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === editingOrder.id}
                onClick={() => {
                  setEditingOrderId(null);
                  setEditLines([]);
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {receivingOrder ? (
          <form onSubmit={(e) => void onConfirmReceive(e)} style={{ marginTop: '1rem' }}>
            <h3>
              部分收货 — <span className="mono">{receivingOrder.number}</span>
            </h3>
            <p className="status-msg" style={{ marginTop: 0 }}>
              本次数量默认剩余量；填 0 表示本轮不收该行。
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已收/订购</th>
                  <th className="num">剩余</th>
                  <th>本次收货</th>
                </tr>
              </thead>
              <tbody>
                {receivingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.receivedQuantity);
                  return (
                    <tr key={line.id}>
                      <td>
                        {item ? (
                          <>
                            <span className="mono">{item.sku}</span> · {item.name}
                          </>
                        ) : (
                          <span className="mono">{line.itemId.slice(0, 8)}</span>
                        )}
                      </td>
                      <td className="num">
                        {line.receivedQuantity}/{line.quantity}
                      </td>
                      <td className="num">{remaining}</td>
                      <td>
                        <input
                          className="field"
                          value={receiveQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setReceiveQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={remaining <= 0}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === receivingOrder.id}>
                {busyId === receivingOrder.id ? '收货中…' : '确认收货'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === receivingOrder.id}
                onClick={() => {
                  setReceivingOrderId(null);
                  setReceiveQtys({});
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
