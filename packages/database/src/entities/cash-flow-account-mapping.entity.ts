import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/** Mirror of `@silky/contracts` CashFlowSection (avoid database→contracts dep). */
type CashFlowSectionColumn = 'operating' | 'investing' | 'financing';
/** Mirror of `@silky/contracts` CashFlowWcRole. */
type CashFlowWcRoleColumn = 'none' | 'asset' | 'liability';

/**
 * Per-tenant GL account → cash-flow section / WC role mapping.
 * Seeds mirror former hardcoded operating counterpart + WC code sets.
 */
@Entity({ name: 'cash_flow_account_mappings' })
@Index(['tenantId', 'accountId'], { unique: true })
export class CashFlowAccountMappingEntity extends TenantBaseEntity {
  @Column({ name: 'account_id', type: 'varchar', length: 36 })
  accountId!: string;

  @Column({ type: 'varchar', length: 32 })
  section!: CashFlowSectionColumn;

  /** Indirect-method working-capital role; `none` when not in WC bridge. */
  @Column({ name: 'wc_role', type: 'varchar', length: 16, default: 'none' })
  wcRole!: CashFlowWcRoleColumn;

  /** Seeded defaults; may update section/wcRole but not delete. */
  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem!: boolean;
}
