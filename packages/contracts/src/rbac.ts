import type { PermissionAction, PermissionResource } from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

export interface RoleDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  permissions: PermissionDto[];
}

export type ListRolesQuery = PageQuery;

export interface PermissionDto {
  id: string;
  resource: PermissionResource;
  action: PermissionAction;
}

export interface CreateRoleRequest {
  code: string;
  name: string;
  permissionIds: string[];
}

/** At least one of name/code is required. */
export interface UpdateRoleRequest {
  name?: string;
  code?: string;
}

export interface SetRolePermissionsRequest {
  permissionIds: string[];
}

/** userId comes from the path (`PUT /users/:id/roles`). */
export interface AssignRolesRequest {
  roleIds: string[];
}
