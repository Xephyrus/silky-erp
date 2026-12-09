import { Column, Entity, Index } from 'typeorm';
import type {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'approval_requests' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'documentType', 'documentId'])
@Index(['tenantId', 'status'])
export class ApprovalRequestEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'document_type', type: 'varchar', length: 32 })
  documentType!: ApprovalDocumentType;

  @Column({ name: 'document_id', type: 'varchar', length: 36 })
  documentId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: ApprovalRequestStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment!: string | null;

  @Column({ name: 'submitted_by_user_id', type: 'varchar', length: 36 })
  submittedByUserId!: string;

  @Column({ name: 'submitted_at', type: dateTimeType() })
  submittedAt!: Date;

  @Column({ name: 'decided_by_user_id', type: 'varchar', length: 36, nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_at', type: dateTimeType(), nullable: true })
  decidedAt!: Date | null;

  @Column({ name: 'decision_note', type: 'varchar', length: 500, nullable: true })
  decisionNote!: string | null;

  /** Null when using the implicit single unrestricted step. */
  @Column({ name: 'flow_id', type: 'varchar', length: 36, nullable: true })
  flowId!: string | null;

  @Column({ name: 'step_order', type: 'int', default: 1 })
  stepOrder!: number;

  @Column({ name: 'step_count', type: 'int', default: 1 })
  stepCount!: number;

  /** Snapshot at submit; null for transfer/WO. */
  @Column({
    name: 'document_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  documentAmount!: string | null;

  @Column({ name: 'approver_role_id', type: 'varchar', length: 36, nullable: true })
  approverRoleId!: string | null;
}
