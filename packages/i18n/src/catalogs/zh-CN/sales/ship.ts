/** Keys under `sales.*` → `ship` — keep zh-CN / en in sync. */
export const salesShipMessages = {
  'sales.ship.action': '出货',
  'sales.ship.busy': '出货中…',
  'sales.ship.confirm': '确认出货',
  'sales.ship.done': '{number} 已出货',
  'sales.ship.hint': '本次数量默认剩余量；填 0 表示本轮不发该行。',
  'sales.ship.partial': '{number} 部分出货',
  'sales.ship.qtyRequired': '请至少填写一行大于 0 的出货数量',
  'sales.ship.remaining': '剩余',
  'sales.ship.shippedOrdered': '已发/订购',
  'sales.ship.thisQty': '本次出货',
  'sales.ship.title': '部分出货 — {number}',
  'sales.ship.warehouseRequired': '请选择出货仓库',
} as const;
