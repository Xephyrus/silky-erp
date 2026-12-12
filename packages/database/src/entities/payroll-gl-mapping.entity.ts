import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Per-tenant GL account mapping for payroll accrual / payout.
 * One row per tenant; defaults seed to 6602 / 2211 / 2241.
 */
@Entity({ name: 'payroll_gl_mappings' })
@Index(['tenantId'], { unique: true })
export class PayrollGlMappingEntity extends TenantBaseEntity {
  /** Wage expense (Dr on post). Default COA 6602. */
  @Column({ name: 'expense_account_id', type: 'varchar', length: 36 })
  expenseAccountId!: string;

  /** Wages payable / take-home (Cr on post, Dr on payout). Default 2211. */
  @Column({ name: 'wages_payable_account_id', type: 'varchar', length: 36 })
  wagesPayableAccountId!: string;

  /** SI/HF payable (Cr on post). Default 2241. */
  @Column({ name: 'social_payable_account_id', type: 'varchar', length: 36 })
  socialPayableAccountId!: string;
}
