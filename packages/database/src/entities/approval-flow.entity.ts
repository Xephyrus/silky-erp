import { Column, Entity, Index } from 'typeorm';
import type {
  ApprovalDocumentType,
  ApprovalStepDecisionMode,
} from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'approval_flows' })
@Index(['tenantId', 'documentType'], { unique: true })
export class ApprovalFlowEntity extends TenantBaseEntity {
  @Column({ name: 'document_type', type: 'varchar', length: 32 })
  documentType!: ApprovalDocumentType;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}

@Entity({ name: 'approval_flow_steps' })
@Index(['tenantId', 'flowId', 'stepOrder'], { unique: true })
export class ApprovalFlowStepEntity extends TenantBaseEntity {
  @Column({ name: 'flow_id', type: 'varchar', length: 36 })
  flowId!: string;

  @Column({ name: 'step_order', type: 'int' })
  stepOrder!: number;

  /**
   * Step applies when documentAmount >= amountMin.
   * Null = always apply (also used for transfer/WO with null amount).
   */
  @Column({
    name: 'amount_min',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  amountMin!: string | null;

  /**
   * First/primary role (compat + display). Prefer `approverRoleIdsJson` when set.
   * Null = any user with approval_request:update when no JSON roles either.
   */
  @Column({ name: 'approver_role_id', type: 'varchar', length: 36, nullable: true })
  approverRoleId!: string | null;

  /** JSON string[] of role ids for ANY/ALL; empty/null falls back to approverRoleId. */
  @Column({
    name: 'approver_role_ids',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  approverRoleIdsJson!: string | null;

  /** JSON string[] of explicit approver user ids (user matrix); optional with roles. */
  @Column({
    name: 'approver_user_ids',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  approverUserIdsJson!: string | null;

  /** ANY = 或签; ALL = 会签. */
  @Column({
    name: 'decision_mode',
    type: 'varchar',
    length: 16,
    default: 'ANY',
  })
  decisionMode!: ApprovalStepDecisionMode;
}
