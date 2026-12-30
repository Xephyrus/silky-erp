/** Keys under `purchase.*` → `vendor` — keep zh-CN / en in sync. */
export const purchaseVendorMessages = {
  'purchase.vendor.cannotDeleteWithOpenOrders': '有未结采购单时不能删除供应商',
  'purchase.vendor.codeExists': '供应商编码已存在：{code}',
  'purchase.vendor.notDeleted': '供应商未被删除',
  'purchase.vendor.notFound': '供应商不存在',
  'purchase.vendor.paymentTermsDaysInvalid': '账期天数须为 ≥ 0 的整数',
  'purchase.vendors.colPaymentTerms': '账期（天）',
  'purchase.vendors.confirmDelete': '确认删除供应商 {code}？有未结采购单时会被拒绝。',
  'purchase.vendors.create': '新建供应商',
  'purchase.vendors.created': '供应商已创建',
  'purchase.vendors.deleted': '供应商已删除',
  'purchase.vendors.paymentTermsPlaceholder': '空/0=签发即到期',
  'purchase.vendors.restored': '供应商已恢复',
  'purchase.vendors.save': '保存供应商',
  'purchase.vendors.title': '供应商',
  'purchase.vendors.updated': '供应商已更新',
} as const;
