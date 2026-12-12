export function sumStockQty(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.quantity), 0);
}

export function sumStockReserved(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.reservedQuantity ?? 0), 0);
}

export function sumStockAvailable(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.availableQuantity ?? 0), 0);
}

export function findSlice(levels, itemId, warehouseId, binId, lotCode) {
  return (Array.isArray(levels) ? levels : []).find(
    (row) =>
      row.itemId === itemId &&
      row.warehouseId === warehouseId &&
      row.binId === binId &&
      (row.lotCode ?? '') === (lotCode ?? ''),
  );
}
