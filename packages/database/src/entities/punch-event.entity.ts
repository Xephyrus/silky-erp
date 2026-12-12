import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

/**
 * Raw punch-clock events (generic import placeholder — no vendor protocol).
 */
@Entity({ name: 'punch_events' })
@Index(['tenantId', 'externalKey'], { unique: true })
@Index(['tenantId', 'employeeId', 'workDate'])
export class PunchEventEntity extends TenantBaseEntity {
  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  @Column({ name: 'punched_at', type: dateTimeType() })
  punchedAt!: Date;

  /** Calendar work date derived from punchedAt (YYYY-MM-DD). */
  @Column({ name: 'work_date', type: 'varchar', length: 10 })
  workDate!: string;

  /** Ingest channel; Phase-1 placeholder only supports IMPORT. */
  @Column({ type: 'varchar', length: 32, default: 'IMPORT' })
  source!: string;

  /** Optional idempotency key from the device/file (unique per tenant when set). */
  @Column({ name: 'external_key', type: 'varchar', length: 120, nullable: true })
  externalKey!: string | null;
}
