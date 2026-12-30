/** Keys under `inventory.*` → `adjust` — keep zh-CN / en in sync. */
export const inventoryAdjustMessages = {
  'inventory.adjust.defaultBin': 'DEFAULT (auto)',
  'inventory.adjust.lotPlaceholder': 'Empty = no lot; or type a new code',
  'inventory.adjust.noLevelsAfter': 'No stock levels after adjustment',
  'inventory.adjust.qtyInvalid': 'Adjustment quantity must be a non-zero number',
  'inventory.adjust.quantityNonZero': 'Adjustment quantity must be a non-zero number',
  'inventory.adjust.reasonPlaceholder': 'e.g. stocktake variance',
  'inventory.adjust.reasonRequired': 'Adjustment reason is required',
  'inventory.adjust.reasonRequiredUi': 'Adjustment reason is required',
  'inventory.adjust.reasonTooLong': 'Adjustment reason must be at most 200 characters',
  'inventory.adjust.signedQty': 'Quantity (signed)',
  'inventory.adjust.submit': 'Adjust',
  'inventory.adjust.success': 'Stock adjusted',
  'inventory.adjust.title': 'Manual adjust',
} as const;
