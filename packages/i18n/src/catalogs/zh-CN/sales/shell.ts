/** Keys under `sales.*` → `shell` — keep zh-CN / en in sync. */
export const salesShellMessages = {
  'sales.invalidStatus': '无效状态：{status}',
  'sales.lines.add': '添加行',
  'sales.lines.remove': '删除行',
  'sales.loading': '加载销售…',
  'sales.pageLede': '多行草稿可编辑；价目表取默认单价；提交审批通过后校验信用并预留库存；提交前可按履约仓做缺料采购生成关联 DRAFT PO；出货/冲回必须使用同一仓库。退货单独立入库，不改销售单已发数量。',
  'sales.pageTitle': '销售',
  'sales.pricedLines.noPriceForItem': '物料 {itemId} 无价格；请提供单价或配置价目表',
  'sales.tab.billing': '应收开票',
  'sales.tab.masters': '客户价目',
  'sales.tab.orders': '销售单',
  'sales.tab.quotes': '报价',
  'sales.tab.returns': '退货',
  'sales.textTooLong': '文本最多 {maxLen} 个字符',
  'sales.warehouseIdRequiredToSubmit': '提交时 warehouseId 为必填',
} as const;
