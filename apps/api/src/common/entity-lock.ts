import type { EntityManager, FindOptionsWhere, ObjectLiteral, Repository } from 'typeorm';

function supportsPessimisticLock(manager: EntityManager): boolean {
  const type = manager.connection.options.type;
  return type === 'postgres' || type === 'mysql' || type === 'mariadb';
}

/** Row lock when the driver supports it; sql.js / sqlite fall back to plain find. */
export async function findOneForUpdate<Entity extends ObjectLiteral>(
  manager: EntityManager,
  repository: Repository<Entity>,
  where: FindOptionsWhere<Entity>,
): Promise<Entity | null> {
  if (supportsPessimisticLock(manager)) {
    return repository.findOne({
      where,
      lock: { mode: 'pessimistic_write' },
    });
  }
  return repository.findOne({ where });
}
