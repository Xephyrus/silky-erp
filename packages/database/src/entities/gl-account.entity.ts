import { Column, Entity, Index } from 'typeorm';
import type { GlAccountType } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'gl_accounts' })
@Index(['tenantId', 'code'], { unique: true })
export class GlAccountEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 32 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 32 })
  type!: GlAccountType;

  @Column({ name: 'is_postable', type: 'boolean', default: true })
  isPostable!: boolean;

  /** Seeded system accounts; code/type protected from casual edits. */
  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem!: boolean;

  /**
   * Foreign cash account currency (ISO 4217). Null = tenant base currency.
   * Only meaningful for postable ASSET cash/bank accounts.
   */
  @Column({ type: 'varchar', length: 3, nullable: true })
  currency!: string | null;
}
