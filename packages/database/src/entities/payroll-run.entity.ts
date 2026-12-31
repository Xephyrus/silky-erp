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

  /** Cumulative bank payout amount against Σ line netPay. */
  @Column({
    name: 'paid_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  paidAmount!: string;

  /** Last bank account used for payout (optional; omit → GL 1001). */
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;

  /** Monotonic seq for payroll_run_payout journal sourceId (`${id}#${seq}`). */
  @Column({ name: 'payout_event_seq', type: 'int', default: 0 })
  payoutEventSeq!: number;

  /**
   * Monotonic seq for reposted payroll_run accrual journal sourceId (`${id}#${seq}`).
   * 0 covers legacy rows and the initial posting, whose sourceId is the bare run id.
   */
  @Column({ name: 'accrual_event_seq', type: 'int', default: 0 })
  accrualEventSeq!: number;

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

  /** Hours from WO op reports (actualMinutes/60) in the payroll month. */
  @Column({
    name: 'production_hours',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  productionHours!: string;

  /** Regular hourly pay for production hours (1.0×, not OT multiplier). */
  @Column({
    name: 'production_pay',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  productionPay!: string;

  /** Count of DONE WO ops attributed to the employee in the month. */
  @Column({
    name: 'piece_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  pieceQuantity!: string;

  /** pieceRate × pieceQuantity. */
  @Column({
    name: 'piece_pay',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  piecePay!: string;

  /** productionPay × commissionRate/100. */
  @Column({
    name: 'commission_pay',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  commissionPay!: string;

  /** Late/early/missing minutes from shift-compare (payrollDeductAnomalies shifts). */
  @Column({
    name: 'shift_anomaly_minutes',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  shiftAnomalyMinutes!: string;

  /** minuteRate × shiftAnomalyMinutes (full monthly base). */
  @Column({
    name: 'shift_anomaly_deduction',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  shiftAnomalyDeduction!: string;

  @Column({ name: 'gross_pay', type: 'decimal', precision: 18, scale: 4 })
  grossPay!: string;

  /** Employee social-insurance withholding. */
  @Column({
    name: 'employee_si',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  employeeSi!: string;

  /** Employer social-insurance contribution. */
  @Column({
    name: 'employer_si',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  employerSi!: string;

  /** Employee housing-fund withholding. */
  @Column({
    name: 'employee_hf',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  employeeHf!: string;

  /** Employer housing-fund contribution. */
  @Column({
    name: 'employer_hf',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  employerHf!: string;

  /** Take-home = grossPay − employeeSi − employeeHf (floored at 0). */
  @Column({
    name: 'net_pay',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  netPay!: string;
}
