import { Column, Entity, Index } from 'typeorm';
import type { LotStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'lots' })
@Index('UQ_lots_tenant_item_code_alive', ['tenantId', 'itemId', 'code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class LotEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  /** ISO date (YYYY-MM-DD) or null. */
  @Column({ name: 'expiry_date', type: 'varchar', length: 10, nullable: true })
  expiryDate!: string | null;

  @Column({ type: 'varchar', length: 32, default: 'ACTIVE' })
  status!: LotStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;
}
