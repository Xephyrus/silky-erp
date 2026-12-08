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
}
