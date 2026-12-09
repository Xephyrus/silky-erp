import { Column, Entity, Index } from 'typeorm';
import type { LeaveType } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/** Tenant annual entitlement by leave type (natural year grant). */
@Entity({ name: 'leave_policies' })
@Index(['tenantId', 'leaveType'], { unique: true })
export class LeavePolicyEntity extends TenantBaseEntity {
  @Column({ name: 'leave_type', type: 'varchar', length: 32 })
  leaveType!: LeaveType;

  @Column({ name: 'annual_days', type: 'decimal', precision: 18, scale: 4 })
  annualDays!: string;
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
}
