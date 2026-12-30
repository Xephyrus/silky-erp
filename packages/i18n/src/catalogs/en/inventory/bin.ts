/** Keys under `inventory.*` → `bin` — keep zh-CN / en in sync. */
export const inventoryBinMessages = {
  'inventory.bin.cannotDeleteDefault': 'Cannot delete the DEFAULT bin',
  'inventory.bin.cannotDeleteWithStock': 'Cannot delete bin with stock or reservations',
  'inventory.bin.cannotRenameDefault': 'Cannot rename DEFAULT bin code',
  'inventory.bin.codeExists': 'Bin code already exists: {code}',
  'inventory.bin.codeRequired': 'Bin code is required',
  'inventory.bin.notFound': 'Warehouse bin not found',
  'inventory.bins.codeRequired': 'Bin code is required',
  'inventory.bins.create': 'Create bin',
  'inventory.bins.created': 'Bin created',
  'inventory.bins.defaultCol': 'Default',
  'inventory.bins.defaultSuffix': ' · default',
  'inventory.bins.deleted': 'Bin {code} deleted',
  'inventory.bins.empty': 'No bins yet',
  'inventory.bins.lede': 'Creating a warehouse seeds a DEFAULT bin; levels are sliced by bin+lot. The default bin cannot be deleted.',
  'inventory.bins.title': 'Bins',
} as const;
