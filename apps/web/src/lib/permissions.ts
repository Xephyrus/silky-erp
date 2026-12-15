/**
 * Client-side permission checks aligned with API `PermissionsGuard`:
 * `resource:manage` implies any action on that resource.
 */
export function hasPermission(
  granted: readonly string[] | null | undefined,
  required: string,
): boolean {
  if (!granted?.length) return false;
  if (granted.includes(required)) return true;
  const resource = required.split(':')[0];
  return Boolean(resource && granted.includes(`${resource}:manage`));
}

export function hasAnyPermission(
  granted: readonly string[] | null | undefined,
  required: readonly string[],
): boolean {
  if (required.length === 0) return true;
  return required.some((code) => hasPermission(granted, code));
}

/** Decode JWT payload permissions without verifying the signature (UI only). */
export function permissionsFromAccessToken(
  accessToken: string,
): { permissions: string[]; roles: string[] } | null {
  try {
    const parts = accessToken.split('.');
    if (parts.length < 2 || !parts[1]) return null;
    const json = base64UrlDecode(parts[1]);
    const payload = JSON.parse(json) as {
      permissions?: unknown;
      roles?: unknown;
    };
    const permissions = Array.isArray(payload.permissions)
      ? payload.permissions.filter((p): p is string => typeof p === 'string')
      : null;
    const roles = Array.isArray(payload.roles)
      ? payload.roles.filter((r): r is string => typeof r === 'string')
      : [];
    if (!permissions) return null;
    return { permissions, roles };
  } catch {
    return null;
  }
}

function base64UrlDecode(segment: string): string {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);
  return atob(base64);
}
