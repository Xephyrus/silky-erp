'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { InlineLoading } from '../../components/page-loading';
import type {
  ItemDto,
  ListStockMovementsQuery,
  PageMeta,
  StockLevelDto,
  StockMovementDto,
  WarehouseDto,
} from '@silky/contracts';
import { ApiError, inventoryApi } from '../../lib/api';

const MOVEMENT_TYPES = ['INBOUND', 'OUTBOUND', 'ADJUSTMENT', 'TRANSFER'] as const;
type MovementTypeFilter = (typeof MOVEMENT_TYPES)[number] | '';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 8 ? id.slice(0, 8) : id;
}

/** date input (YYYY-MM-DD) → ISO bounds for occurredAt filter */
function dayStartIso(date: string): string | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function dayEndIso(date: string): string | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T23:59:59.999`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function InventoryPanel() {
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [levels, setLevels] = useState<StockLevelDto[]>([]);
  const [movements, setMovements] = useState<StockMovementDto[]>([]);
  const [movementMeta, setMovementMeta] = useState<PageMeta | null>(null);
  const [movementPage, setMovementPage] = useState(1);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [filterItemId, setFilterItemId] = useState('');
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterType, setFilterType] = useState<MovementTypeFilter>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [showDeletedItems, setShowDeletedItems] = useState(false);
  const [showDeletedWarehouses, setShowDeletedWarehouses] = useState(false);

  const [sku, setSku] = useState('');
  const [itemName, setItemName] = useState('');
  const [unit, setUnit] = useState('kg');

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editSku, setEditSku] = useState('');
  const [editName, setEditName] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editActive, setEditActive] = useState(true);

  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [editWhCode, setEditWhCode] = useState('');
  const [editWhName, setEditWhName] = useState('');

  const [levelItemId, setLevelItemId] = useState('');
  const [levelWarehouseId, setLevelWarehouseId] = useState('');

  const [adjustItemId, setAdjustItemId] = useState('');
  const [adjustWarehouseId, setAdjustWarehouseId] = useState('');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');

  const [transferItemId, setTransferItemId] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [transferQty, setTransferQty] = useState('1');

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );

  const loadMovements = useCallback(async () => {
    setMovementsLoading(true);
    try {
      const paged = await inventoryApi.listMovements({
        page: movementPage,
        pageSize: 20,
        itemId: filterItemId || undefined,
        warehouseId: filterWarehouseId || undefined,
        type: filterType
          ? (filterType as NonNullable<ListStockMovementsQuery['type']>)
          : undefined,
        from: dayStartIso(filterFrom),
        to: dayEndIso(filterTo),
      });
      setMovements(paged.items);
      setMovementMeta(paged.meta);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setMovementsLoading(false);
    }
  }, [
    filterFrom,
    filterItemId,
    filterTo,
    filterType,
    filterWarehouseId,
    movementPage,
  ]);

  const loadLevels = useCallback(async () => {
    try {
      const nextLevels = await inventoryApi.listStockLevels({
        itemId: levelItemId || undefined,
        warehouseId: levelWarehouseId || undefined,
      });
      setLevels(nextLevels);
    } catch (err) {
      setError(errMessage(err));
    }
  }, [levelItemId, levelWarehouseId]);

  const refreshMasters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextItems, nextWarehouses] = await Promise.all([
        inventoryApi.listItems({ deletedOnly: showDeletedItems || undefined }),
        inventoryApi.listWarehouses({ deletedOnly: showDeletedWarehouses || undefined }),
      ]);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      if (!adjustItemId && firstActive) setAdjustItemId(firstActive.id);
      if (!transferItemId && firstActive) setTransferItemId(firstActive.id);
      if (!adjustWarehouseId && nextWarehouses[0]) setAdjustWarehouseId(nextWarehouses[0].id);
      if (!fromWarehouseId && nextWarehouses[0]) setFromWarehouseId(nextWarehouses[0].id);
      if (!toWarehouseId && nextWarehouses[1]) setToWarehouseId(nextWarehouses[1].id);
      else if (!toWarehouseId && nextWarehouses[0]) setToWarehouseId(nextWarehouses[0].id);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    adjustItemId,
    adjustWarehouseId,
    fromWarehouseId,
    showDeletedItems,
    showDeletedWarehouses,
    toWarehouseId,
    transferItemId,
  ]);

  const refresh = useCallback(async () => {
    await refreshMasters();
    await loadLevels();
    await loadMovements();
  }, [loadLevels, loadMovements, refreshMasters]);

  useEffect(() => {
    void refreshMasters();
  }, [refreshMasters]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  useEffect(() => {
    void loadLevels();
  }, [loadLevels]);

  function setMovementFilter<T>(setter: (value: T) => void, value: T) {
    setter(value);
    setMovementPage(1);
  }

  function startEditItem(item: ItemDto) {
    setEditingItemId(item.id);
    setEditSku(item.sku);
    setEditName(item.name);
    setEditUnit(item.unit);
    setEditActive(item.isActive);
  }

  function startEditWarehouse(warehouse: WarehouseDto) {
    setEditingWhId(warehouse.id);
    setEditWhCode(warehouse.code);
    setEditWhName(warehouse.name);
  }

  async function onCreateItem(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.createItem({
        sku: sku.trim(),
        name: itemName.trim(),
        unit: unit.trim() || 'kg',
      });
      setSku('');
      setItemName('');
      setMessage('物料已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateItem(event: FormEvent) {
    event.preventDefault();
    if (!editingItemId) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.updateItem(editingItemId, {
        sku: editSku.trim(),
        name: editName.trim(),
        unit: editUnit.trim(),
        isActive: editActive,
      });
      setEditingItemId(null);
      setMessage('物料已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onCreateWarehouse(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.createWarehouse({
        code: whCode.trim(),
        name: whName.trim(),
      });
      setWhCode('');
      setWhName('');
      setMessage('仓库已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onUpdateWarehouse(event: FormEvent) {
    event.preventDefault();
    if (!editingWhId) return;
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.updateWarehouse(editingWhId, {
        code: editWhCode.trim(),
        name: editWhName.trim(),
      });
      setEditingWhId(null);
      setMessage('仓库已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }


  async function onRestoreItem(item: ItemDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreItem(item.id);
      setMessage('物料已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onRestoreWarehouse(warehouse: WarehouseDto) {
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.restoreWarehouse(warehouse.id);
      setMessage('仓库已恢复');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteItem(item: ItemDto) {
    if (!window.confirm(`确认删除物料 ${item.sku}？有库存或未结单据时会被拒绝。`)) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteItem(item.id);
      if (editingItemId === item.id) setEditingItemId(null);
      setMessage('物料已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onDeleteWarehouse(warehouse: WarehouseDto) {
    if (!window.confirm(`确认删除仓库 ${warehouse.code}？有库存时会被拒绝。`)) {
      return;
    }
    setMessage(null);
    setError(null);
    try {
      await inventoryApi.deleteWarehouse(warehouse.id);
      if (editingWhId === warehouse.id) setEditingWhId(null);
      setMessage('仓库已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onAdjust(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(adjustQty);
    if (!Number.isFinite(quantity) || quantity === 0) {
      setError('调整数量必须为非零数字');
      return;
    }
    const reason = adjustReason.trim();
    if (!reason) {
      setError('请填写调整原因');
      return;
    }
    try {
      await inventoryApi.adjustStock({
        itemId: adjustItemId,
        warehouseId: adjustWarehouseId,
        quantity,
        reason,
      });
      setAdjustReason('');
      setMessage('库存已调整');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onTransfer(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const quantity = Number(transferQty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('调拨数量必须为正数');
      return;
    }
    try {
      await inventoryApi.transferStock({
        itemId: transferItemId,
        fromWarehouseId,
        toWarehouseId,
        quantity,
      });
      setMessage('调拨完成');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    }
  }

  return (
    <div className="page">
      <h1>库存</h1>
      <p>主数据维护、水位查看、手工调整与仓间调拨。</p>
      <StatusBanner error={error} message={message} />

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">物料</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedItems}
              onChange={(e) => setShowDeletedItems(e.target.checked)}
            />
            显示已删除
          </label>
        </div>
        {loading ? (
          <InlineLoading />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>名称</th>
                <th>单位</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="mono">{item.sku}</td>
                  <td>{item.name}</td>
                  <td>{item.unit}</td>
                  <td>{item.isActive ? '启用' : '停用'}</td>
                  <td className="flex flex-wrap gap-2">
                    {showDeletedItems ? (
                      <Button variant="secondary" onClick={() => void onRestoreItem(item)}>
                        恢复
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" onClick={() => startEditItem(item)}>
                          编辑
                        </Button>
                        <Button variant="ghost" onClick={() => void onDeleteItem(item)}>
                          删除
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!showDeletedItems ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateItem}>
          <label>
            SKU
            <input className="field" value={sku} onChange={(e) => setSku(e.target.value)} required />
          </label>
          <label>
            名称
            <input
              className="field"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
            />
          </label>
          <label>
            单位
            <input className="field" value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </label>
          <div className="form-actions">
            <Button type="submit">新建物料</Button>
          </div>
        </form>
        {editingItemId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateItem}>
            <label>
              SKU
              <input
                className="field"
                value={editSku}
                onChange={(e) => setEditSku(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </label>
            <label>
              单位
              <input
                className="field"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                required
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              启用
            </label>
            <div className="form-actions">
              <Button type="submit">保存物料</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingItemId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base">仓库</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showDeletedWarehouses}
              onChange={(e) => setShowDeletedWarehouses(e.target.checked)}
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
            {warehouses.map((warehouse) => (
              <tr key={warehouse.id}>
                <td className="mono">{warehouse.code}</td>
                <td>{warehouse.name}</td>
                <td className="flex flex-wrap gap-2">
                  {showDeletedWarehouses ? (
                    <Button
                      variant="secondary"
                      onClick={() => void onRestoreWarehouse(warehouse)}
                    >
                      恢复
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => startEditWarehouse(warehouse)}
                      >
                        编辑
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => void onDeleteWarehouse(warehouse)}
                      >
                        删除
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showDeletedWarehouses ? (
          <>
        <form className="form-grid mt-4"  onSubmit={onCreateWarehouse}>
          <label>
            编码
            <input
              className="field"
              value={whCode}
              onChange={(e) => setWhCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <input
              className="field"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">新建仓库</Button>
          </div>
        </form>
        {editingWhId ? (
          <form className="form-grid mt-4"  onSubmit={onUpdateWarehouse}>
            <label>
              编码
              <input
                className="field"
                value={editWhCode}
                onChange={(e) => setEditWhCode(e.target.value)}
                required
              />
            </label>
            <label>
              名称
              <input
                className="field"
                value={editWhName}
                onChange={(e) => setEditWhName(e.target.value)}
                required
              />
            </label>
            <div className="form-actions">
              <Button type="submit">保存仓库</Button>
              <Button type="button" variant="ghost" onClick={() => setEditingWhId(null)}>
                取消
              </Button>
            </div>
          </form>
        ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">库存水位</h2>
        <div className="form-grid mb-3">
          <label>
            物料
            <select
              className="field"
              value={levelItemId}
              onChange={(e) => setLevelItemId(e.target.value)}
            >
              <option value="">全部</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            仓库
            <select
              className="field"
              value={levelWarehouseId}
              onChange={(e) => setLevelWarehouseId(e.target.value)}
            >
              <option value="">全部</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {loading ? (
          <p className="status-msg">加载中…</p>
        ) : levels.length === 0 ? (
          <p className="status-msg">暂无库存水位。可先收货或手工调整。</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>物料</th>
                <th>仓库</th>
                <th className="num">数量</th>
              </tr>
            </thead>
            <tbody>
              {levels.map((level) => {
                const item = itemMap.get(level.itemId);
                const warehouse = warehouseMap.get(level.warehouseId);
                return (
                  <tr key={level.id}>
                    <td className="mono">{item?.sku ?? level.itemId.slice(0, 8)}</td>
                    <td>{item?.name ?? '—'}</td>
                    <td>
                      {warehouse
                        ? `${warehouse.code} · ${warehouse.name}`
                        : level.warehouseId.slice(0, 8)}
                    </td>
                    <td className="num">{level.quantity}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">库存流水</h2>
        <p className="status-msg mt-0">按时间倒序分页；筛选在服务端执行。</p>
        <div className="form-grid mb-3">
          <label>
            物料
            <select
              className="field"
              value={filterItemId}
              onChange={(e) => setMovementFilter(setFilterItemId, e.target.value)}
            >
              <option value="">全部</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            仓库
            <select
              className="field"
              value={filterWarehouseId}
              onChange={(e) => setMovementFilter(setFilterWarehouseId, e.target.value)}
            >
              <option value="">全部</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            类型
            <select
              className="field"
              value={filterType}
              onChange={(e) =>
                setMovementFilter(setFilterType, e.target.value as MovementTypeFilter)
              }
            >
              <option value="">全部</option>
              {MOVEMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label>
            从
            <input
              className="field"
              type="date"
              value={filterFrom}
              onChange={(e) => setMovementFilter(setFilterFrom, e.target.value)}
            />
          </label>
          <label>
            到
            <input
              className="field"
              type="date"
              value={filterTo}
              onChange={(e) => setMovementFilter(setFilterTo, e.target.value)}
            />
          </label>
        </div>
        {movementsLoading ? (
          <p className="status-msg">加载中…</p>
        ) : movements.length === 0 ? (
          <p className="status-msg">暂无流水（或筛选无结果）。</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>时间</th>
                <th>类型</th>
                <th>物料</th>
                <th>仓库</th>
                <th className="num">数量</th>
                <th>参考</th>
                <th>原因</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((row) => {
                const item = itemMap.get(row.itemId);
                const warehouse = warehouseMap.get(row.warehouseId);
                const refLabel = row.referenceType
                  ? `${row.referenceType}:${shortId(row.referenceId)}`
                  : '—';
                return (
                  <tr key={row.id}>
                    <td className="mono">
                      {new Date(row.occurredAt).toLocaleString()}
                    </td>
                    <td className="mono">{row.type}</td>
                    <td>
                      {item ? (
                        <>
                          <span className="mono">{item.sku}</span> · {item.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.itemId)}</span>
                      )}
                    </td>
                    <td>
                      {warehouse ? (
                        <>
                          <span className="mono">{warehouse.code}</span> · {warehouse.name}
                        </>
                      ) : (
                        <span className="mono">{shortId(row.warehouseId)}</span>
                      )}
                    </td>
                    <td className="num">{row.quantity}</td>
                    <td className="mono">{refLabel}</td>
                    <td>{row.reason?.trim() ? row.reason : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {movementMeta ? (
          <div className="form-actions mt-3 items-center">
            <span className="status-msg">
              第 {movementMeta.page}/{movementMeta.totalPages} 页 · 共 {movementMeta.total} 条
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage <= 1 || movementsLoading}
              onClick={() => setMovementPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={movementPage >= movementMeta.totalPages || movementsLoading}
              onClick={() => setMovementPage((p) => p + 1)}
            >
              下一页
            </Button>
          </div>
        ) : null}
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">手工调整</h2>
        <form className="form-grid" onSubmit={onAdjust}>
          <label>
            物料
            <select
              className="field"
              value={adjustItemId}
              onChange={(e) => setAdjustItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            仓库
            <select
              className="field"
              value={adjustWarehouseId}
              onChange={(e) => setAdjustWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量（有符号）
            <input
              className="field"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              required
            />
          </label>
          <label>
            原因
            <input
              className="field"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
              maxLength={200}
              placeholder="如：盘点差异"
            />
          </label>
          <div className="form-actions">
            <Button type="submit">调整</Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2 className="mb-3 text-base">仓间调拨</h2>
        <form className="form-grid" onSubmit={onTransfer}>
          <label>
            物料
            <select
              className="field"
              value={transferItemId}
              onChange={(e) => setTransferItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            源仓
            <select
              className="field"
              value={fromWarehouseId}
              onChange={(e) => setFromWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            目标仓
            <select
              className="field"
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.code} · {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量
            <input
              className="field"
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit">调拨</Button>
            <Button type="button" variant="secondary" onClick={() => void refresh()}>
              刷新
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
