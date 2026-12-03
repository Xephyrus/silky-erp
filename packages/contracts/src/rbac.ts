import type { PermissionAction, PermissionResource } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface RoleDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  permissions: PermissionDto[];
}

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

export interface SetRolePermissionsRequest {
  permissionIds: string[];
}

/** userId comes from the path (`PUT /users/:id/roles`). */
export interface AssignRolesRequest {
  roleIds: string[];
}
