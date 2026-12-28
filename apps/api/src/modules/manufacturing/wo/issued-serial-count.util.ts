import { EntityManager, In } from 'typeorm';
import { ItemEntity } from '@silky/database';

/**
 * Sum issued qty for serialTracked components for cancel reconciliation.
 *
 * Legacy issues predate serial outbound recording and may have fractional
 * quantities; they must not block cancellation. Missing serial records are
 * handled as legacy by the caller, while restoring MORE than issued is still
 * rejected as corruption.
 */
export async function expectedIssuedSerialCount(
  tenantId: string,
  issuedByItem: Map<string, number>,
  manager: EntityManager,
): Promise<number> {
  if (issuedByItem.size === 0) return 0;
  const itemIds = [...issuedByItem.keys()];
  const items = await manager.getRepository(ItemEntity).find({
    where: { tenantId, id: In(itemIds) },
    select: ['id', 'serialTracked'],
  });
  const tracked = new Set(
    items.filter((item) => item.serialTracked).map((item) => item.id),
  );
  let expected = 0;
  for (const [itemId, qty] of issuedByItem) {
    if (!tracked.has(itemId)) continue;
    if (!Number.isFinite(qty) || qty <= 0) continue;
    expected += qty;
  }
  return expected;
}
