import type { TenantScoped } from './common.js';

export interface TenantDto {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface OrganizationDto extends TenantScoped {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
}

export interface CreateOrganizationRequest {
  name: string;
  code: string;
  parentId?: string | null;
}

export interface UserDto extends TenantScoped {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  organizationId: string | null;
}
