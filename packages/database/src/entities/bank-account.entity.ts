import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'bank_accounts' })
@Index(['tenantId', 'code'], { unique: true })
export class BankAccountEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'gl_account_id', type: 'varchar', length: 36 })
  glAccountId!: string;

  /** ISO 4217; defaults to tenant base or linked GL account currency. */
  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
