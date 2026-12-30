/** Keys under `sales.*` → `ship` — keep zh-CN / en in sync. */
export const salesShipMessages = {
  'sales.ship.action': 'Ship',
  'sales.ship.busy': 'Shipping…',
  'sales.ship.confirm': 'Confirm ship',
  'sales.ship.done': '{number} shipped',
  'sales.ship.hint': 'This qty defaults to remaining; 0 skips the line this round.',
  'sales.ship.partial': '{number} partially shipped',
  'sales.ship.qtyRequired': 'Enter at least one ship quantity > 0',
  'sales.ship.remaining': 'Remaining',
  'sales.ship.shippedOrdered': 'Shipped/ordered',
  'sales.ship.thisQty': 'Ship now',
  'sales.ship.title': 'Partial ship — {number}',
  'sales.ship.warehouseRequired': 'Select a ship warehouse',
} as const;
