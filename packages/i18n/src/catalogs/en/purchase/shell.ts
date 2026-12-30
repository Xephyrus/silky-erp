/** Keys under `purchase.*` → `shell` — keep zh-CN / en in sync. */
export const purchaseShellMessages = {
  'purchase.invalidStatus': 'Invalid status: {status}',
  'purchase.lines.add': 'Add line',
  'purchase.lines.remove': 'Remove line',
  'purchase.loading': 'Loading purchase…',
  'purchase.pageLede': 'Multi-line DRAFT POs with editable lines; after approval, receive by line quantity. POs from sales shortages show the linked SO number. Returns are separate and do not change PO received quantity.',
  'purchase.pageTitle': 'Purchase',
  'purchase.tab.billing': 'AP invoices',
  'purchase.tab.orders': 'Purchase orders',
  'purchase.tab.returns': 'Returns',
  'purchase.tab.rfq': 'RFQ',
  'purchase.tab.vendors': 'Vendors',
  'purchase.textTooLong': 'Text must be at most {maxLen} characters',
} as const;
