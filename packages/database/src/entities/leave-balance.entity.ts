import { Column, Entity, Index } from 'typeorm';
import type { LeaveAccrualMode, LeaveType } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/** Tenant annual entitlement by leave type (natural year grant). */
@Entity({ name: 'leave_policies' })
@Index(['tenantId', 'leaveType'], { unique: true })
export class LeavePolicyEntity extends TenantBaseEntity {
  @Column({ name: 'leave_type', type: 'varchar', length: 32 })
  leaveType!: LeaveType;

  @Column({ name: 'annual_days', type: 'decimal', precision: 18, scale: 4 })
  annualDays!: string;

  /** FULL = grant once; MONTHLY = accrue annualDays/12 per month. */
  @Column({
    name: 'accrual_mode',
    type: 'varchar',
    length: 16,
    default: 'FULL',
  })
  accrualMode!: LeaveAccrualMode;

  /** Max remaining days that may carry into the next natural year (0 = none). */
  @Column({
    name: 'carryover_max_days',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  carryoverMaxDays!: string;
}

/** Optional per-employee override of annual days for a leave type. */
@Entity({ name: 'leave_entitlements' })
@Index(['tenantId', 'employeeId', 'leaveType'], { unique: true })
export class LeaveEntitlementEntity extends TenantBaseEntity {
  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  @Column({ name: 'leave_type', type: 'varchar', length: 32 })
  leaveType!: LeaveType;

  @Column({ name: 'annual_days', type: 'decimal', precision: 18, scale: 4 })
  annualDays!: string;
}

/** Natural-year balance: remaining = grantedDays − usedDays. */
@Entity({ name: 'leave_balances' })
@Index(['tenantId', 'employeeId', 'leaveType', 'year'], { unique: true })
export class LeaveBalanceEntity extends TenantBaseEntity {
  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  @Column({ name: 'leave_type', type: 'varchar', length: 32 })
  leaveType!: LeaveType;

  @Column({ type: 'int' })
  year!: number;

  @Column({ name: 'granted_days', type: 'decimal', precision: 18, scale: 4 })
  grantedDays!: string;

  @Column({ name: 'used_days', type: 'decimal', precision: 18, scale: 4, default: 0 })
  usedDays!: string;

  /** Days carried in from the prior year (included in grantedDays). */
  @Column({
    name: 'carried_in_days',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  carriedInDays!: string;

  /**
   * MONTHLY: months 1..N already accrued this year (0 = none).
   * FULL: 12 once the annual grant is applied.
   */
  @Column({ name: 'accrued_through_month', type: 'int', default: 12 })
  accruedThroughMonth!: number;
}
