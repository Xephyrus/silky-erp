import type { PageQuery, TenantScoped } from './common.js';

export type OrganizationType = 'ORGANIZATION' | 'DEPARTMENT';

export interface TenantDto {
  id: string;
  name: string;
  slug: string;
  /** Functional / GL currency (ISO 4217). */
  baseCurrency: string;
  /** AP three-way match qty over-bill tolerance percent (default 0). */
  apMatchQtyTolerancePct: number;
  /** AP three-way match unit-price variance tolerance percent (default 2). */
  apMatchPriceTolerancePct: number;
  /**
   * When true, credit/debit note apply onto invoices requires the same
   * sales/purchase order when both sides have an order id (default false).
   */
  cnDnRequireSameSource: boolean;
  createdAt: string;
}

/** Mutable via PUT /tenants/current. At least baseCurrency required historically; tolerances optional. */
export interface UpdateTenantRequest {
  baseCurrency: string;
  apMatchQtyTolerancePct?: number;
  apMatchPriceTolerancePct?: number;
  cnDnRequireSameSource?: boolean;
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
