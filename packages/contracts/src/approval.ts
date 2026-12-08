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
}

export interface ListApprovalRequestsQuery extends PageQuery {
  status?: ApprovalRequestStatus;
  documentType?: ApprovalDocumentType;
  documentId?: string;
}

export interface DecideApprovalRequestRequest {
  decisionNote?: string | null;
}
