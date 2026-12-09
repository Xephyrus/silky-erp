import type {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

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
  approverRoleId: string | null;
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
  approverRoleId: string | null;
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
    approverRoleId?: string | null;
  }>;
}

export interface ListApprovalFlowsQuery {
  documentType?: ApprovalDocumentType;
}
