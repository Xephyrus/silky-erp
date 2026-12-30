/** Keys under `sales.*` → `unship` — keep zh-CN / en in sync. */
export const salesUnshipMessages = {
  'sales.unship.action': '冲回',
  'sales.unship.busy': '冲回中…',
  'sales.unship.confirm': '确认冲回',
  'sales.unship.full': '{number} 已全部冲回出货',
  'sales.unship.hint': '本次数量默认已发量；填 0 表示本轮不冲回该行。',
  'sales.unship.partial': '{number} 已冲回部分出货',
  'sales.unship.qtyRequired': '请至少填写一行大于 0 的冲回数量',
  'sales.unship.thisQty': '本次冲回',
  'sales.unship.title': '冲回出货 — {number}',
  'sales.unship.warehouseRequired': '请选择冲回仓库',
} as const;
