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
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  refreshExpiresIn: string;
  user: AuthUserDto;
}

export interface RefreshRequest {
  refreshToken: string;
}

export type RefreshResponse = LoginResponse;

export interface LogoutRequest {
  refreshToken: string;
}
