'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { InlineLoading } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  ItemDto,
  ListSalesOrdersQuery,
  PageMeta,
  SalesOrderDto,
  WarehouseDto,
} from '@silky/contracts';
import { ApiError, inventoryApi, salesApi } from '../../lib/api';

const SO_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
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
    quantity: '4',
    unitPrice: '20',
  };
}

export function SalesPanel() {
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<SalesOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shipWarehouseId, setShipWarehouseId] = useState('');

  const [showDeletedCustomers, setShowDeletedCustomers] = useState(false);
  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editCustomerCode, setEditCustomerCode] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');

  const [soCustomerId, setSoCustomerId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null);
  const [shipQtys, setShipQtys] = useState<Record<string, string>>({});
  const [unshippingOrderId, setUnshippingOrderId] = useState<string | null>(null);
  const [unshipQtys, setUnshipQtys] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const customerMap = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextCustomers, nextItems, nextWarehouses, pagedOrders] = await Promise.all([
        salesApi.listCustomers({ deletedOnly: showDeletedCustomers || undefined }),
        inventoryApi.listItems(),
        inventoryApi.listWarehouses(),
        salesApi.listOrders({
          page: orderPage,
          pageSize: 20,
          status: orderStatus
            ? (orderStatus as NonNullable<ListSalesOrdersQuery['status']>)
            : undefined,
          number: orderNumber.trim() || undefined,
          customerId: filterCustomerId || undefined,
          from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
          to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
        }),
      ]);
      setCustomers(nextCustomers);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      if (!soCustomerId && nextCustomers[0]) setSoCustomerId(nextCustomers[0].id);
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      if (!shipWarehouseId && nextWarehouses[0]) setShipWarehouseId(nextWarehouses[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    filterCustomerId,
    filterFrom,
    filterTo,
    orderNumber,
    orderPage,
    orderStatus,
    shipWarehouseId,
    showDeletedCustomers,
    soCustomerId,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function startEditCustomer(customer: CustomerDto) {
    setEditingCustomerId(customer.id);
    setEditCustomerCode(customer.code);
    setEditCustomerName(customer.name);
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

  function startShip(order: SalesOrderDto) {
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      const remaining = Math.max(0, line.quantity - line.shippedQuantity);
      qtys[line.id] = String(remaining);
    }
    setShippingOrderId(order.id);
    setShipQtys(qtys);
    setUnshippingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startUnship(order: SalesOrderDto) {
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      qtys[line.id] = String(Math.max(0, line.shippedQuantity));
    }
    setUnshippingOrderId(order.id);
    setUnshipQtys(qtys);
    setShippingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startEditOrder(order: SalesOrderDto) {
    setEditingOrderId(order.id);
    setEditCustomerId(order.customerId);
    setEditLines(
      order.lines.map((line) => ({
        key: line.id,
        itemId: line.itemId,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setShippingOrderId(null);
    setUnshippingOrderId(null);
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

  async function onCreateCustomer(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await salesApi.createCustomer({
        code: customerCode.trim(),
        name: customerName.trim(),
      });
      setCustomerCode('');
      setCustomerName('');
      setMessage('客户已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateCustomer(event: FormEvent) {
    event.preventDefault();
    if (!editingCustomerId) return;
    setError(null);
    setMessage(null);
    try {
      await salesApi.updateCustomer(editingCustomerId, {
        code: editCustomerCode.trim(),
        name: editCustomerName.trim(),
      });
      setEditingCustomerId(null);
      setMessage('客户已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreCustomer(customer: CustomerDto) {
    setError(null);
    setMessage(null);
    try {
      await salesApi.restoreCustomer(customer.id);
      setMessage('客户已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteCustomer(customer: CustomerDto) {
    if (!window.confirm(`确认删除客户 ${customer.code}？有未结销售单时会被拒绝。`)) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deleteCustomer(customer.id);
      if (editingCustomerId === customer.id) setEditingCustomerId(null);
      setMessage('客户已删除');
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
      await salesApi.createOrder({
        customerId: soCustomerId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      setMessage('销售单已创建（DRAFT）');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function runOrderAction(order: SalesOrderDto, action: 'confirm' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(`确认删除草稿 ${order.number}？`);
      if (!ok) return;
    }
    setBusyId(order.id);
    try {
      if (action === 'confirm') {
        await salesApi.confirmOrder(order.id);
        setMessage(`${order.number} 已确认`);
      } else if (action === 'cancel') {
        await salesApi.cancelOrder(order.id);
        setMessage(`${order.number} 已取消`);
      } else {
        await salesApi.deleteOrder(order.id);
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
      const updated = await salesApi.updateOrder(editingOrderId, {
        customerId: editCustomerId,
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

  async function onConfirmShip(event: FormEvent) {
    event.preventDefault();
    if (!shippingOrderId) return;
    const order = orders.find((row) => row.id === shippingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(shipQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的出货数量');
      return;
    }
    if (!shipWarehouseId) {
      setError('请选择出货仓库');
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesApi.shipOrder(order.id, {
        warehouseId: shipWarehouseId,
        lines,
      });
      setShippingOrderId(null);
      setShipQtys({});
      setMessage(
        updated.status === 'PARTIALLY_SHIPPED'
          ? `${order.number} 部分出货`
          : `${order.number} 已出货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnship(event: FormEvent) {
    event.preventDefault();
    if (!unshippingOrderId) return;
    const order = orders.find((row) => row.id === unshippingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(unshipQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError('请至少填写一行大于 0 的冲回数量');
      return;
    }
    if (!shipWarehouseId) {
      setError('请选择冲回仓库');
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await salesApi.unshipOrder(order.id, {
        warehouseId: shipWarehouseId,
        lines,
      });
      setUnshippingOrderId(null);
      setUnshipQtys({});
      setMessage(
        updated.status === 'CONFIRMED'
          ? `${order.number} 已全部冲回出货`
          : `${order.number} 已冲回部分出货`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const shippingOrder = orders.find((order) => order.id === shippingOrderId) ?? null;
  const unshippingOrder = orders.find((order) => order.id === unshippingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;

  return (
    <div className="page">
      <h1>销售</h1>
      <p>多行草稿销售单可编辑明细；确认后可按行数量部分出货扣减库存。</p>
      <StatusBanner error={error} message={message} />

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">客户</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedCustomers}
              onChange={(e) => setShowDeletedCustomers(e.target.checked)}
            />
            显示已删除
          </label>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>编码</th>
              <th>名称</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td className="mono">{customer.code}</td>
                <td>{customer.name}</td>
                <td className="flex flex-wrap gap-2">
                  {showDeletedCustomers ? (
                    <Button variant="secondary" onClick={() => void onRestoreCustomer(customer)}>
                      恢复
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary" onClick={() => startEditCustomer(customer)}>
                        编辑
                      </Button>
                      <Button variant="ghost" onClick={() => void onDeleteCustomer(customer)}>
                        删除
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showDeletedCustomers ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateCustomer}>
          <label>
            编码
            <input
              className="field"
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
              className="field"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建客户</Button>
          </div>
        </form>
        {editingCustomerId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateCustomer}>
            <label>
              编码
              <input
                className="field"
                value={editCustomerCode}
                onChange={(e) => setEditCustomerCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editCustomerName}
                onChange={(e) => setEditCustomerName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存客户</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingCustomerId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">新建销售单</h2>
        <form onSubmit={(e) => void onCreateOrder(e)}>
          <label>
            客户
            <select
              className="field"
              value={soCustomerId}
              onChange={(e) => setSoCustomerId(e.target.value)}
              required
            >
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </option>
              ))}
            </select>
          </label>
          <table className="table mt-3" >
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
        <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
          <h2 className="m-0 text-base">销售单</h2>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40">
              单号
              <input
                className="field"
                value={orderNumber}
                onChange={(e) => {
                  setOrderPage(1);
                  setOrderNumber(e.target.value);
                }}
                placeholder="模糊匹配"
              />
            </label>
            <label className="min-w-40">
              客户
              <select
                className="field"
                value={filterCustomerId}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterCustomerId(e.target.value);
                }}
              >
                <option value="">全部</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-40">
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
                {SO_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-36">
              从
              <input
                className="field"
                type="date"
                value={filterFrom}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterFrom(e.target.value);
                }}
              />
            </label>
            <label className="min-w-36">
              到
              <input
                className="field"
                type="date"
                value={filterTo}
                onChange={(e) => {
                  setOrderPage(1);
                  setFilterTo(e.target.value);
                }}
              />
            </label>
            <label className="min-w-[220px]">
              出货仓库
              <select
                className="field"
                value={shipWarehouseId}
                onChange={(e) => setShipWarehouseId(e.target.value)}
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
          <p className="status-msg">暂无销售单</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>单号</th>
                <th>客户</th>
                <th>状态</th>
                <th>行摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const customer = customerMap.get(order.customerId);
                const lineSummary = order.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.shippedQuantity}/${line.quantity}`;
                  })
                  .join(', ');
                const canConfirm = order.status === 'DRAFT';
                const canEdit = order.status === 'DRAFT';
                const canCancel = order.status === 'DRAFT' || order.status === 'CONFIRMED';
                const canShip =
                  order.status === 'CONFIRMED' || order.status === 'PARTIALLY_SHIPPED';
                const canUnship = order.lines.some((line) => line.shippedQuantity > 0);
                return (
                  <tr key={order.id}>
                    <td className="mono">{order.number}</td>
                    <td>{customer ? customer.code : order.customerId.slice(0, 8)}</td>
                    <td><StatusBadge status={order.status} /></td>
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
                        {canConfirm ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id}
                            onClick={() => void runOrderAction(order, 'confirm')}
                          >
                            确认
                          </Button>
                        ) : null}
                        {canShip ? (
                          <Button
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => startShip(order)}
                          >
                            出货
                          </Button>
                        ) : null}
                        {canUnship ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === order.id || !shipWarehouseId}
                            onClick={() => startUnship(order)}
                          >
                            冲回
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
          <div className="form-actions form-actions mt-3 items-center" >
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
          <form onSubmit={(e) => void onUpdateOrder(e)} className="mt-4">
            <h3>
              编辑草稿 — <span className="mono">{editingOrder.number}</span>
            </h3>
            <label>
              客户
              <select
                className="field"
                value={editCustomerId}
                onChange={(e) => setEditCustomerId(e.target.value)}
                required
              >
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.code} · {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <table className="table mt-3" >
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

        {shippingOrder ? (
          <form onSubmit={(e) => void onConfirmShip(e)} className="mt-4">
            <h3>
              部分出货 — <span className="mono">{shippingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0" >
              本次数量默认剩余量；填 0 表示本轮不发该行。
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已发/订购</th>
                  <th className="num">剩余</th>
                  <th>本次出货</th>
                </tr>
              </thead>
              <tbody>
                {shippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
                  const remaining = Math.max(0, line.quantity - line.shippedQuantity);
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
                        {line.shippedQuantity}/{line.quantity}
                      </td>
                      <td className="num">{remaining}</td>
                      <td>
                        <input
                          className="field"
                          value={shipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setShipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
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
              <Button type="submit" disabled={busyId === shippingOrder.id}>
                {busyId === shippingOrder.id ? '出货中…' : '确认出货'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === shippingOrder.id}
                onClick={() => {
                  setShippingOrderId(null);
                  setShipQtys({});
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : null}

        {unshippingOrder ? (
          <form onSubmit={(e) => void onConfirmUnship(e)} className="mt-4">
            <h3>
              冲回出货 — <span className="mono">{unshippingOrder.number}</span>
            </h3>
            <p className="status-msg mt-0">
              本次数量默认已发量；填 0 表示本轮不冲回该行。
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>物料</th>
                  <th className="num">已发/订购</th>
                  <th>本次冲回</th>
                </tr>
              </thead>
              <tbody>
                {unshippingOrder.lines.map((line) => {
                  const item = itemMap.get(line.itemId);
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
                        {line.shippedQuantity}/{line.quantity}
                      </td>
                      <td>
                        <input
                          className="field"
                          value={unshipQtys[line.id] ?? '0'}
                          onChange={(e) =>
                            setUnshipQtys((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={line.shippedQuantity <= 0}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="form-actions">
              <Button type="submit" disabled={busyId === unshippingOrder.id}>
                {busyId === unshippingOrder.id ? '冲回中…' : '确认冲回'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busyId === unshippingOrder.id}
                onClick={() => {
                  setUnshippingOrderId(null);
                  setUnshipQtys({});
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
