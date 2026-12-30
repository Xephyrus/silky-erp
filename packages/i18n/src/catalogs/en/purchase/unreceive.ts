/** Keys under `purchase.*` → `unreceive` — keep zh-CN / en in sync. */
export const purchaseUnreceiveMessages = {
  'purchase.unreceive.action': 'Unreceive',
  'purchase.unreceive.busy': 'Unreceiving…',
  'purchase.unreceive.confirm': 'Confirm unreceive',
  'purchase.unreceive.full': '{number} fully unreceived',
  'purchase.unreceive.hint': 'Quantity defaults to received; enter 0 to skip this line. Unreceive warehouse must have enough stock.',
  'purchase.unreceive.partial': '{number} partially unreceived',
  'purchase.unreceive.qtyRequired': 'Enter at least one unreceive quantity greater than 0',
  'purchase.unreceive.thisQty': 'This unreceive',
  'purchase.unreceive.title': 'Unreceive — {number}',
  'purchase.unreceive.warehouseRequired': 'Select an unreceive warehouse',
} as const;
