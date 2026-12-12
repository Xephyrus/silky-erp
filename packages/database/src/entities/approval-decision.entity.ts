import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

/**
 * One vote on a PENDING approval request.
 * Same user may cast multiple votes when holding several required roles (ALL).
 * Each role may be satisfied at most once per request.
 */
@Entity({ name: 'approval_decisions' })
@Index(['tenantId', 'requestId'])
@Index(['tenantId', 'requestId', 'userId', 'roleId'], { unique: true })
export class ApprovalDecisionEntity extends TenantBaseEntity {
  @Column({ name: 'request_id', type: 'varchar', length: 36 })
  requestId!: string;

  @Column({ name: 'user_id', type: 'varchar', length: 36 })
  userId!: string;

  /** Role this vote satisfies; null when the step had no role gate. */
  @Column({ name: 'role_id', type: 'varchar', length: 36, nullable: true })
  roleId!: string | null;

  @Column({ name: 'decided_at', type: dateTimeType() })
  decidedAt!: Date;

  @Column({ name: 'decision_note', type: 'varchar', length: 500, nullable: true })
  decisionNote!: string | null;
}
