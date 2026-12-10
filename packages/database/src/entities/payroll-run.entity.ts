import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { PayrollRunStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'payroll_runs' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'year', 'month'])
@Index(['tenantId', 'activePeriodKey'], { unique: true })
export class PayrollRunEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ type: 'int' })
  year!: number;

  @Column({ type: 'int' })
  month!: number;

  /**
   * Soft unique period key while DRAFT/POSTED/PAID (`YYYY-MM`).
   * Cleared to null on CANCELLED so a new run can reuse the period.
   */
  @Column({ name: 'active_period_key', type: 'varchar', length: 16, nullable: true })
  activePeriodKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PayrollRunStatus;

  @Column({ name: 'posted_at', type: dateTimeType(), nullable: true })
  postedAt!: Date | null;

  @Column({ name: 'paid_at', type: dateTimeType(), nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'payout_notes', type: 'varchar', length: 500, nullable: true })
  payoutNotes!: string | null;
}

@Entity({ name: 'payroll_lines' })
@Index(['tenantId', 'payrollRunId', 'employeeId'], { unique: true })
export class PayrollLineEntity extends TenantBaseEntity {
  @Column({ name: 'payroll_run_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PayrollRunEntity, {
    name: 'FK_payroll_lines_run',
    onDelete: 'CASCADE',
  })
  payrollRunId!: string;

  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  @Column({ name: 'base_salary', type: 'decimal', precision: 18, scale: 4 })
  baseSalary!: string;

  @Column({ name: 'overtime_hours', type: 'decimal', precision: 18, scale: 4, default: 0 })
  overtimeHours!: string;

  @Column({ name: 'overtime_pay', type: 'decimal', precision: 18, scale: 4, default: 0 })
  overtimePay!: string;

  @Column({
    name: 'unpaid_leave_days',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  unpaidLeaveDays!: string;

  @Column({
    name: 'unpaid_leave_deduction',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  unpaidLeaveDeduction!: string;

  @Column({ name: 'gross_pay', type: 'decimal', precision: 18, scale: 4 })
  grossPay!: string;
}
