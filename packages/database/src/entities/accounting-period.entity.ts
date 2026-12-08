import { Column, Entity, Index } from 'typeorm';
import type { AccountingPeriodStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'accounting_periods' })
@Index(['tenantId', 'code'], { unique: true })
export class AccountingPeriodEntity extends TenantBaseEntity {
  /** YYYY-MM */
  @Column({ type: 'varchar', length: 7 })
  code!: string;

  @Column({ type: 'int' })
  year!: number;

  @Column({ type: 'int' })
  month!: number;

  /** ISO date YYYY-MM-DD */
  @Column({ name: 'start_date', type: 'varchar', length: 10 })
  startDate!: string;

  /** ISO date YYYY-MM-DD */
  @Column({ name: 'end_date', type: 'varchar', length: 10 })
  endDate!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: AccountingPeriodStatus;

  @Column({ name: 'closed_at', type: dateTimeType(), nullable: true })
  closedAt!: Date | null;
}
