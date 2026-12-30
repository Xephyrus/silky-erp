/** Keys under `purchase.*` → `unreceive` — keep zh-CN / en in sync. */
export const purchaseUnreceiveMessages = {
  'purchase.unreceive.action': '冲回',
  'purchase.unreceive.busy': '冲回中…',
  'purchase.unreceive.confirm': '确认冲回',
  'purchase.unreceive.full': '{number} 已全部冲回收货',
  'purchase.unreceive.hint': '本次数量默认已收量；填 0 表示本轮不冲回该行。冲回仓库须有足够库存。',
  'purchase.unreceive.partial': '{number} 已冲回部分收货',
  'purchase.unreceive.qtyRequired': '请至少填写一行大于 0 的冲回数量',
  'purchase.unreceive.thisQty': '本次冲回',
  'purchase.unreceive.title': '冲回收货 — {number}',
  'purchase.unreceive.warehouseRequired': '请选择冲回仓库',
} as const;
