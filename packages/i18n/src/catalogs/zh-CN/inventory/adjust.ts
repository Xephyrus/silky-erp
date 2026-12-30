/** Keys under `inventory.*` → `adjust` — keep zh-CN / en in sync. */
export const inventoryAdjustMessages = {
  'inventory.adjust.defaultBin': 'DEFAULT（自动）',
  'inventory.adjust.lotPlaceholder': '空=无批次；可选手输新码',
  'inventory.adjust.noLevelsAfter': '调整后无库存水位',
  'inventory.adjust.qtyInvalid': '调整数量必须为非零数字',
  'inventory.adjust.quantityNonZero': '调整数量必须为非零数字',
  'inventory.adjust.reasonPlaceholder': '如：盘点差异',
  'inventory.adjust.reasonRequired': '调整原因为必填',
  'inventory.adjust.reasonRequiredUi': '请填写调整原因',
  'inventory.adjust.reasonTooLong': '调整原因最多 200 个字符',
  'inventory.adjust.signedQty': '数量（有符号）',
  'inventory.adjust.submit': '调整',
  'inventory.adjust.success': '库存已调整',
  'inventory.adjust.title': '手工调整',
} as const;
