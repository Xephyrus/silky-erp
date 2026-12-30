/** Keys under `sales.*` → `shortage` — keep zh-CN / en in sync. */
export const salesShortageMessages = {
  'sales.shortage.colCovered': '已覆盖',
  'sales.shortage.colOpen': '开放量',
  'sales.shortage.colShortage': '缺料',
  'sales.shortage.created': '已生成采购草稿 {poNumber}（关联 {soNumber}）',
  'sales.shortage.createDraft': '生成采购草稿',
  'sales.shortage.generating': '生成中…',
  'sales.shortage.lede': '按履约仓 ATP 计算缺料（开放量 − 可用 − 已关联未取消 PO）；将生成 DRAFT 采购单，收货后再确认销售单。',
  'sales.shortage.noneAvailable': '当前无缺料可采购',
  'sales.shortage.noneInWarehouse': '当前仓无缺料可采购。',
  'sales.shortage.noShortageCovered': '{number} 在该仓无缺料（可用 + 已关联 PO 已覆盖）',
  'sales.shortage.title': '缺料采购 — {number}',
  'sales.shortage.vendorRequired': '请选择供应商',
  'sales.shortage.warehouseRequired': '缺料采购前请先选择履约仓库',
} as const;
