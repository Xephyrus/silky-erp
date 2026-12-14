import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { EmployeeStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { UserEntity } from './user.entity.js';

@Entity({ name: 'employees' })
@Index(['tenantId', 'code'], { unique: true })
@Index(['tenantId', 'userId'], { unique: true })
export class EmployeeEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'organization_id', type: 'varchar', length: 36 })
  @ForeignKey(() => OrganizationEntity, {
    name: 'FK_employees_organization',
  })
  organizationId!: string;

  /** Optional 1:1 link to a login user in the same tenant. */
  @Column({ name: 'user_id', type: 'varchar', length: 36, nullable: true })
  @ForeignKey(() => UserEntity, {
    name: 'FK_employees_user',
    onDelete: 'SET NULL',
  })
  userId!: string | null;

  @Column({ type: 'varchar', length: 32, default: 'ACTIVE' })
  status!: EmployeeStatus;

  /** ISO date (YYYY-MM-DD) or null. */
  @Column({ name: 'hire_date', type: 'varchar', length: 10, nullable: true })
  hireDate!: string | null;

  /** ISO date (YYYY-MM-DD) or null. Last day employed when set. */
  @Column({ name: 'termination_date', type: 'varchar', length: 10, nullable: true })
  terminationDate!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  /** Monthly base salary; null/0 with no pieceRate = excluded from payroll runs. */
  @Column({
    name: 'base_salary',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  baseSalary!: string | null;

  /** Piece rate per completed WO operation; null/0 = no piece pay. */
  @Column({
    name: 'piece_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  pieceRate!: string | null;

  /**
   * Production commission percent (0–100) applied to productionPay.
   * null/0 = no commission.
   */
  @Column({
    name: 'commission_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  commissionRate!: string | null;

  /**
   * Monthly contribution base for SI/HF; null → use baseSalary.
   */
  @Column({
    name: 'contribution_base',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  contributionBase!: string | null;

  /** Employee social-insurance rate percent (0–100); null/0 = none. */
  @Column({
    name: 'si_employee_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  siEmployeeRate!: string | null;

  /** Employer social-insurance rate percent (0–100); null/0 = none. */
  @Column({
    name: 'si_employer_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  siEmployerRate!: string | null;

  /** Employee housing-fund rate percent (0–100); null/0 = none. */
  @Column({
    name: 'hf_employee_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  hfEmployeeRate!: string | null;

  /** Employer housing-fund rate percent (0–100); null/0 = none. */
  @Column({
    name: 'hf_employer_rate',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  hfEmployerRate!: string | null;

  /** Optional default work shift for attendance compare (lite). */
  @Column({ name: 'default_shift_id', type: 'varchar', length: 36, nullable: true })
  defaultShiftId!: string | null;
}
