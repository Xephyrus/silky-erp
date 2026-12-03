export interface LoginRequest {
  email: string;
  password: string;
  /** Optional when email uniquely identifies tenant membership later; required for multi-tenant login. */
  tenantSlug?: string;
}

export interface AuthUserDto {
  id: string;
  tenantId: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  user: AuthUserDto;
}
