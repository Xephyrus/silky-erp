/** Keys under `sales.*` → `unship` — keep zh-CN / en in sync. */
export const salesUnshipMessages = {
  'sales.unship.action': 'Unship',
  'sales.unship.busy': 'Unshipping…',
  'sales.unship.confirm': 'Confirm unship',
  'sales.unship.full': '{number} fully unshipped',
  'sales.unship.hint': 'This qty defaults to shipped; 0 skips the line this round.',
  'sales.unship.partial': '{number} partially unshipped',
  'sales.unship.qtyRequired': 'Enter at least one unship quantity > 0',
  'sales.unship.thisQty': 'Unship now',
  'sales.unship.title': 'Unship — {number}',
  'sales.unship.warehouseRequired': 'Select an unship warehouse',
} as const;
