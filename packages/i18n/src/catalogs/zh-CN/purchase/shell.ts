/** Keys under `purchase.*` → `shell` — keep zh-CN / en in sync. */
export const purchaseShellMessages = {
  'purchase.invalidStatus': '无效状态：{status}',
  'purchase.lines.add': '添加行',
  'purchase.lines.remove': '删除行',
  'purchase.loading': '加载采购…',
  'purchase.pageLede': '多行草稿采购单可编辑明细；提交审批通过后可按行数量部分收货入库。由销售缺料生成的 PO 会显示关联销售单号。退货单独立记账，不改采购单已收数量。',
  'purchase.pageTitle': '采购',
  'purchase.tab.billing': '应付开票',
  'purchase.tab.orders': '采购单',
  'purchase.tab.returns': '退货',
  'purchase.tab.rfq': '询价',
  'purchase.tab.vendors': '供应商',
  'purchase.textTooLong': '文本最多 {maxLen} 个字符',
} as const;
