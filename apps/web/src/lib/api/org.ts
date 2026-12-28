import type {
  AssignRolesRequest,
  CreateOrganizationRequest,
  CreateUserRequest,
  CreateRoleRequest,
  UpdateRoleRequest,
  DashboardSummaryDto,
  OrganizationDto,
  PermissionDto,
  TenantDto,
  UpdateOrganizationRequest,
  ListRolesQuery,
  ListUsersQuery,
  RoleDto,
  SetRolePermissionsRequest,
  SetUserPasswordRequest,
  UpdateUserRequest,
  UserDto,
  ApprovalFlowDto,
  ApprovalRequestDto,
  DecideApprovalRequestRequest,
  ListApprovalRequestsQuery,
  UpsertApprovalFlowRequest,
} from '@silky/contracts';
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  requestPaged,
} from './client';

function approvalListQuery(params?: ListApprovalRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.documentType) q.set('documentType', params.documentType);
  if (params.documentId) q.set('documentId', params.documentId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function rolesListQuery(params?: ListRolesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function usersListQuery(params?: ListUsersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const dashboardApi = {
  summary: () => apiGet<DashboardSummaryDto>('/dashboard/summary'),
};

export const organizationApi = {
  currentTenant: () => apiGet<TenantDto | null>('/tenants/current'),
  updateCurrentTenant: (body: {
    baseCurrency: string;
    apMatchQtyTolerancePct?: number;
    apMatchPriceTolerancePct?: number;
  }) => apiPut<TenantDto>('/tenants/current', body),
  listOrganizations: (type?: 'ORGANIZATION' | 'DEPARTMENT') =>
    apiGet<OrganizationDto[]>(
      type ? `/organizations?type=${encodeURIComponent(type)}` : '/organizations',
    ),
  createOrganization: (body: CreateOrganizationRequest) =>
    apiPost<OrganizationDto>('/organizations', body),
  updateOrganization: (id: string, body: UpdateOrganizationRequest) =>
    apiPut<OrganizationDto>(`/organizations/${id}`, body),
  deleteOrganization: (id: string) => apiDelete(`/organizations/${id}`),
};

export const approvalApi = {
  list: (params?: ListApprovalRequestsQuery) =>
    requestPaged<ApprovalRequestDto>(
      `/approval-requests${approvalListQuery(params)}`,
    ),
  get: (id: string) => apiGet<ApprovalRequestDto>(`/approval-requests/${id}`),
  approve: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/approve`, body),
  reject: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/reject`, body),
  cancel: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/cancel`, body),
  listFlows: (documentType?: string) => {
    const q = documentType
      ? `?documentType=${encodeURIComponent(documentType)}`
      : '';
    return apiGet<ApprovalFlowDto[]>(`/approval-flows${q}`);
  },
  getFlow: (documentType: string) =>
    apiGet<ApprovalFlowDto | null>(`/approval-flows/${documentType}`),
  upsertFlow: (documentType: string, body: UpsertApprovalFlowRequest) =>
    apiPut<ApprovalFlowDto>(`/approval-flows/${documentType}`, body),
};

export const rbacApi = {
  listPermissions: () => apiGet<PermissionDto[]>('/permissions'),
  listRoles: (params?: ListRolesQuery) =>
    requestPaged<RoleDto>(`/roles${rolesListQuery(params)}`),
  createRole: (body: CreateRoleRequest) => apiPost<RoleDto>('/roles', body),
  updateRole: (id: string, body: UpdateRoleRequest) =>
    apiPut<RoleDto>(`/roles/${id}`, body),
  setRolePermissions: (id: string, body: SetRolePermissionsRequest) =>
    apiPut<RoleDto>(`/roles/${id}/permissions`, body),
  deleteRole: (id: string) => apiDelete(`/roles/${id}`),
};

export const usersApi = {
  listUsers: (params?: ListUsersQuery) =>
    requestPaged<UserDto>(`/users${usersListQuery(params)}`),
  createUser: (body: CreateUserRequest) => apiPost<UserDto>('/users', body),
  updateUser: (userId: string, body: UpdateUserRequest) =>
    apiPut<UserDto>(`/users/${userId}`, body),
  setPassword: (userId: string, body: SetUserPasswordRequest) =>
    apiPut<UserDto>(`/users/${userId}/password`, body),
  assignRoles: (userId: string, body: AssignRolesRequest) =>
    apiPut<UserDto>(`/users/${userId}/roles`, body),
};
