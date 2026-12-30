/** Keys under `sales.*` → `shortage` — keep zh-CN / en in sync. */
export const salesShortageMessages = {
  'sales.shortage.colCovered': 'Covered',
  'sales.shortage.colOpen': 'Open',
  'sales.shortage.colShortage': 'Shortage',
  'sales.shortage.created': 'Purchase draft {poNumber} created (linked to {soNumber})',
  'sales.shortage.createDraft': 'Create purchase draft',
  'sales.shortage.generating': 'Generating…',
  'sales.shortage.lede': 'ATP shortage at fulfillment WH (open − available − linked open POs); creates a DRAFT PO; receive stock before confirming the sales order.',
  'sales.shortage.noneAvailable': 'No shortage to purchase',
  'sales.shortage.noneInWarehouse': 'No shortage at this warehouse.',
  'sales.shortage.noShortageCovered': '{number} has no shortage at this WH (available + linked POs cover demand)',
  'sales.shortage.title': 'Shortage purchase — {number}',
  'sales.shortage.vendorRequired': 'Select a vendor',
  'sales.shortage.warehouseRequired': 'Select a fulfillment warehouse before shortage purchase',
} as const;
