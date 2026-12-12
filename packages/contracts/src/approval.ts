import type {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  ApprovalStepDecisionMode,
} from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

export interface ApprovalDecisionDto {
  id: string;
  userId: string;
  roleId: string | null;
  decidedAt: string;
  decisionNote: string | null;
}

export interface ApprovalRequestDto extends TenantScoped {
  id: string;
  number: string;
  documentType: ApprovalDocumentType;
  documentId: string;
  status: ApprovalRequestStatus;
  comment: string | null;
  submittedByUserId: string;
  submittedAt: string;
  decidedByUserId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  flowId: string | null;
  stepOrder: number;
  stepCount: number;
  documentAmount: string | null;
  /** First required role (compat); prefer requiredRoleIds. */
  approverRoleId: string | null;
  requiredRoleIds: string[];
  /** Explicit approver users snapshotted for this step. */
  requiredUserIds: string[];
  decisionMode: ApprovalStepDecisionMode;
  decisions: ApprovalDecisionDto[];
  /** For ALL mode while PENDING: roles still needing a vote. */
  pendingRoleIds: string[];
  /** For ALL mode while PENDING: users still needing a vote. */
  pendingUserIds: string[];
  /** Whether the current caller may approve/reject this pending step. */
  canDecide?: boolean;
}

export interface ListApprovalRequestsQuery extends PageQuery {
  status?: ApprovalRequestStatus;
  documentType?: ApprovalDocumentType;
  documentId?: string;
}

export interface DecideApprovalRequestRequest {
  decisionNote?: string | null;
}

export interface ApprovalFlowStepDto {
  id?: string;
  stepOrder: number;
  amountMin: string | null;
  /** First role (compat). */
  approverRoleId: string | null;
  /** Roles for ANY/ALL; empty when only users or unrestricted. */
  approverRoleIds: string[];
  /** Explicit approver users (user matrix); optional with roles. */
  approverUserIds: string[];
  decisionMode: ApprovalStepDecisionMode;
}

export interface ApprovalFlowDto extends TenantScoped {
  id: string;
  documentType: ApprovalDocumentType;
  name: string;
  isActive: boolean;
  steps: ApprovalFlowStepDto[];
}

export interface UpsertApprovalFlowRequest {
  name?: string;
  isActive?: boolean;
  steps: Array<{
    stepOrder: number;
    amountMin?: number | string | null;
    /** Legacy single role; merged into approverRoleIds when that is omitted. */
    approverRoleId?: string | null;
    /** Preferred multi-role list for ANY/ALL. */
    approverRoleIds?: string[] | null;
    /** Explicit approver user ids (user matrix). */
    approverUserIds?: string[] | null;
    decisionMode?: ApprovalStepDecisionMode | string;
  }>;
}

export interface ListApprovalFlowsQuery {
  documentType?: ApprovalDocumentType;
}
