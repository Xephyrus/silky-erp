/** Keys under `sales.*` → `shell` — keep zh-CN / en in sync. */
export const salesShellMessages = {
  'sales.invalidStatus': 'Invalid status: {status}',
  'sales.lines.add': 'Add line',
  'sales.lines.remove': 'Remove line',
  'sales.loading': 'Loading sales…',
  'sales.pageLede': 'Multi-line drafts are editable; price lists supply default unit prices; on approval credit is checked and stock reserved; before submit you can create linked DRAFT POs for shortage at the fulfillment warehouse; ship/unship must use the same warehouse. Returns receive stock independently and do not change shipped quantities on the sales order.',
  'sales.pageTitle': 'Sales',
  'sales.pricedLines.noPriceForItem': 'No price for item {itemId}; provide unitPrice or configure a price list',
  'sales.tab.billing': 'Invoices & credits',
  'sales.tab.masters': 'Customers & prices',
  'sales.tab.orders': 'Sales orders',
  'sales.tab.quotes': 'Quotes',
  'sales.tab.returns': 'Returns',
  'sales.textTooLong': 'Text must be at most {maxLen} characters',
  'sales.warehouseIdRequiredToSubmit': 'warehouseId is required to submit',
} as const;
