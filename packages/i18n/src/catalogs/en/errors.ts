/** Keys under `errors.*` — keep zh-CN / en in sync. */
export const errorsMessages = {
  'errors.unauthorized': 'Unauthorized — please sign in',
  'errors.forbidden': 'Forbidden — insufficient permissions',
  'errors.notFound': 'Resource not found',
  'errors.validationFailed': 'Request validation failed',
  'errors.tenantMismatch': 'Tenant mismatch',
  'errors.conflict': 'Resource conflict',
  'errors.insufficientStock': 'Insufficient stock',
  'errors.internal': 'Internal server error',
  'errors.authContextMissing': 'Authentication context is missing',
  'errors.invalidCredentials': 'Invalid email or password',
  'errors.invalidRefreshToken': 'Invalid refresh token',
  'errors.refreshTokenReuse': 'Refresh token reuse detected',
  'errors.refreshTokenExpired': 'Refresh token expired',
  'errors.notLoggedIn': 'Not signed in — please sign in first',
  'errors.sessionExpired': 'Not signed in or session expired — please sign in again',
  'errors.apiNotReady': 'Backend is not ready yet — please try again shortly',
} as const;
