import type { PageQuery, TenantScoped } from './common.js';

export type OrganizationType = 'ORGANIZATION' | 'DEPARTMENT';

export interface TenantDto {
  id: string;
  name: string;
  slug: string;
  /** Functional / GL currency (ISO 4217). */
  baseCurrency: string;
  createdAt: string;
}

/** Only baseCurrency is mutable via PUT /tenants/current. */
export interface UpdateTenantRequest {
  baseCurrency: string;
}

export interface OrganizationDto extends TenantScoped {
  id: string;
  name: string;
  code: string;
  type: OrganizationType;
  parentId: string | null;
}

export interface CreateOrganizationRequest {
  name: string;
  code: string;
  /** Defaults to ORGANIZATION. DEPARTMENT requires parentId. */
  type?: OrganizationType;
  parentId?: string | null;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateOrganizationRequest {
  name?: string;
  code?: string;
  type?: OrganizationType;
  parentId?: string | null;
}

export interface UserDto extends TenantScoped {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  organizationId: string | null;
  /** Role codes assigned to the user. */
  roles: string[];
}

export type ListUsersQuery = PageQuery;

export interface CreateUserRequest {
  email: string;
  displayName: string;
  password: string;
  organizationId?: string | null;
  /** Optional role ids to assign on create. */
  roleIds?: string[];
}

export interface UpdateUserRequest {
  displayName?: string;
  isActive?: boolean;
  organizationId?: string | null;
}

export interface SetUserPasswordRequest {
  password: string;
}
