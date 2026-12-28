export async function runAuthRbacSuite({ api, timeoutMs, req, results, apiErrorMessage }) {
  const unauth = await fetch(`${api}/items`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  await unauth.text();
  results.push({ step: 'unauth-items', status: unauth.status, ok: unauth.status === 401 });

  const login = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const token = login.accessToken;
  results.push({
    step: 'login',
    ok: Boolean(token),
    tenantId: login.user?.tenantId,
  });

  const me = await req('/auth/me', { token });
  results.push({ step: 'me', ok: me.email === 'admin@silky.local' });

  // JWT `iat` is second-granularity; wait so a rotated access token differs.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const refreshed = await req('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: login.refreshToken },
  });
  const refreshedToken = refreshed.accessToken;
  results.push({
    step: 'refresh',
    ok: Boolean(refreshedToken) && Boolean(refreshed.refreshToken) && refreshedToken !== token,
  });

  const meAfterRefresh = await req('/auth/me', { token: refreshedToken });
  results.push({
    step: 'me-after-refresh',
    ok: meAfterRefresh.email === 'admin@silky.local',
  });

  await req('/auth/logout', {
    method: 'POST',
    body: { refreshToken: refreshed.refreshToken },
  });
  let refreshAfterLogoutBlocked = false;
  try {
    await req('/auth/refresh', {
      method: 'POST',
      body: { refreshToken: refreshed.refreshToken },
    });
  } catch (error) {
    refreshAfterLogoutBlocked = error.status === 401;
  }
  results.push({
    step: 'refresh-after-logout-blocked',
    ok: refreshAfterLogoutBlocked,
  });

  // Continue business flow with a fresh login session (previous refresh was rotated/revoked).
  const login2 = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const sessionToken = login2.accessToken;
  results.push({ step: 'relogin', ok: Boolean(sessionToken) });

  const roles = await req('/roles?pageSize=100', { token: sessionToken });
  results.push({
    step: 'admin-list-roles',
    ok: Array.isArray(roles) && roles.some((role) => role.code === 'admin'),
  });

  const permissions = await req('/permissions', { token: sessionToken });
  results.push({
    step: 'admin-list-permissions',
    ok: Array.isArray(permissions) && permissions.length > 0,
  });

  const roleStamp = Date.now();
  const smokeRoleCode = `smoke-role-${roleStamp}`;
  const smokeRole = await req('/roles', {
    method: 'POST',
    token: sessionToken,
    body: {
      code: smokeRoleCode,
      name: 'Smoke Role',
      permissionIds: [],
    },
  });
  results.push({
    step: 'create-role',
    ok: Boolean(smokeRole?.id) && smokeRole.code === smokeRoleCode,
    id: smokeRole?.id,
  });

  const renamedCode = `smoke-role-r-${roleStamp}`;
  const updatedRole = await req(`/roles/${smokeRole.id}`, {
    method: 'PUT',
    token: sessionToken,
    body: { name: 'Smoke Role Renamed', code: renamedCode },
  });
  results.push({
    step: 'update-role-meta',
    ok: updatedRole?.name === 'Smoke Role Renamed' && updatedRole?.code === renamedCode,
  });

  const rolePermIds = permissions.slice(0, 3).map((p) => p.id);
  const roleWithPerms = await req(`/roles/${smokeRole.id}/permissions`, {
    method: 'PUT',
    token: sessionToken,
    body: { permissionIds: rolePermIds },
  });
  results.push({
    step: 'set-role-permissions',
    ok:
      Array.isArray(roleWithPerms?.permissions) &&
      roleWithPerms.permissions.length === rolePermIds.length,
  });

  const roleTempUser = await req('/users', {
    method: 'POST',
    token: sessionToken,
    body: {
      email: `smoke-role-user-${roleStamp}@silky.local`,
      displayName: 'Smoke Role User',
      password: 'smoke123456',
      roleIds: [smokeRole.id],
    },
  });
  results.push({
    step: 'assign-user-to-smoke-role',
    ok: Boolean(roleTempUser?.id) && roleTempUser.roles?.includes(renamedCode),
  });

  let deleteRoleAssignedBlocked = false;
  try {
    await req(`/roles/${smokeRole.id}`, { method: 'DELETE', token: sessionToken });
  } catch (error) {
    deleteRoleAssignedBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-role-with-users-blocked',
    ok: deleteRoleAssignedBlocked,
  });

  await req(`/users/${roleTempUser.id}/roles`, {
    method: 'PUT',
    token: sessionToken,
    body: { roleIds: [] },
  });
  await req(`/roles/${smokeRole.id}`, { method: 'DELETE', token: sessionToken });
  const rolesAfterDelete = await req('/roles?pageSize=100', { token: sessionToken });
  results.push({
    step: 'delete-role',
    ok: !rolesAfterDelete.some((role) => role.id === smokeRole.id),
  });

  const adminRole = rolesAfterDelete.find((role) => role.code === 'admin');
  const viewerSystemRole = rolesAfterDelete.find((role) => role.code === 'viewer');
  let deleteAdminBlocked = false;
  try {
    await req(`/roles/${adminRole.id}`, { method: 'DELETE', token: sessionToken });
  } catch (error) {
    deleteAdminBlocked = error.status === 400;
  }
  let deleteViewerBlocked = false;
  try {
    await req(`/roles/${viewerSystemRole.id}`, { method: 'DELETE', token: sessionToken });
  } catch (error) {
    deleteViewerBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-system-roles-blocked',
    ok: deleteAdminBlocked && deleteViewerBlocked,
  });

  let adminCodeChangeBlocked = false;
  try {
    await req(`/roles/${adminRole.id}`, {
      method: 'PUT',
      token: sessionToken,
      body: { code: 'admin-renamed' },
    });
  } catch (error) {
    adminCodeChangeBlocked = error.status === 400;
  }
  results.push({
    step: 'admin-code-change-blocked',
    ok: adminCodeChangeBlocked,
  });

  const viewerLogin = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'viewer@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const viewerToken = viewerLogin.accessToken;
  results.push({ step: 'viewer-login', ok: Boolean(viewerToken) });

  let viewerCreateBlocked = false;
  try {
    await req('/items', {
      method: 'POST',
      token: viewerToken,
      body: { sku: `VIEWER-${Date.now()}`, name: 'Blocked', unit: 'kg' },
    });
  } catch (error) {
    viewerCreateBlocked = error.status === 403;
  }
  results.push({ step: 'viewer-create-item-forbidden', ok: viewerCreateBlocked });

  const users = await req('/users?pageSize=100', { token });
  const viewerUser = users.find((user) => user.email === 'viewer@silky.local');
  results.push({
    step: 'list-users-with-roles',
    ok: Boolean(viewerUser?.id) && Array.isArray(viewerUser?.roles),
    roles: viewerUser?.roles,
  });

  const orgs = await req('/organizations', { token });
  const hq = orgs.find((org) => org.code === 'HQ') ?? orgs[0];
  results.push({
    step: 'list-organizations',
    ok: Boolean(hq?.id),
    id: hq?.id,
  });
  const childOrg = await req('/organizations', {
    method: 'POST',
    token,
    body: {
      code: `CHILD-${Date.now()}`,
      name: 'Smoke Child Org',
      parentId: hq.id,
    },
  });
  results.push({
    step: 'create-child-organization',
    ok: Boolean(childOrg?.id) && childOrg.parentId === hq.id,
    id: childOrg?.id,
    parentId: childOrg?.parentId,
  });
  const assignedViewer = await req(`/users/${viewerUser.id}`, {
    method: 'PUT',
    token,
    body: { organizationId: childOrg.id },
  });
  const usersAfterOrg = await req('/users?pageSize=100', { token });
  const viewerAfterOrg = usersAfterOrg.find((user) => user.id === viewerUser.id);
  results.push({
    step: 'assign-user-organization',
    ok:
      assignedViewer?.organizationId === childOrg.id &&
      viewerAfterOrg?.organizationId === childOrg.id,
    organizationId: viewerAfterOrg?.organizationId,
  });

  const renamedChild = await req(`/organizations/${childOrg.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Child Org Renamed' },
  });
  results.push({
    step: 'update-organization',
    ok: renamedChild?.name === 'Smoke Child Org Renamed',
    name: renamedChild?.name,
  });

  let deleteOrgWithUsersBlocked = false;
  try {
    await req(`/organizations/${childOrg.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteOrgWithUsersBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-org-with-users-blocked',
    ok: deleteOrgWithUsersBlocked,
  });

  await req(`/users/${viewerUser.id}`, {
    method: 'PUT',
    token,
    body: { organizationId: null },
  });
  await req(`/organizations/${childOrg.id}`, { method: 'DELETE', token });
  const orgsAfterDelete = await req('/organizations', { token });
  results.push({
    step: 'delete-organization',
    ok: !orgsAfterDelete.some((org) => org.id === childOrg.id),
  });

  let deptWithoutParentBlocked = false;
  try {
    await req('/organizations', {
      method: 'POST',
      token,
      body: {
        code: `DEPT-ROOT-${Date.now()}`,
        name: 'Dept Without Parent',
        type: 'DEPARTMENT',
        parentId: null,
      },
    });
  } catch (error) {
    deptWithoutParentBlocked = error.status === 400;
  }
  results.push({
    step: 'create-department-without-parent-blocked',
    ok: deptWithoutParentBlocked,
  });

  const dept = await req('/organizations', {
    method: 'POST',
    token,
    body: {
      code: `DEPT-${Date.now()}`,
      name: 'Smoke Department',
      type: 'DEPARTMENT',
      parentId: hq.id,
    },
  });
  results.push({
    step: 'create-department',
    ok: Boolean(dept?.id) && dept.type === 'DEPARTMENT' && dept.parentId === hq.id,
    id: dept?.id,
    type: dept?.type,
  });

  const deptsOnly = await req('/organizations?type=DEPARTMENT', { token });
  results.push({
    step: 'list-organizations-type-department',
    ok:
      Array.isArray(deptsOnly) &&
      deptsOnly.every((org) => org.type === 'DEPARTMENT') &&
      deptsOnly.some((org) => org.id === dept.id),
    count: deptsOnly?.length,
  });

  const assignedToDept = await req(`/users/${viewerUser.id}`, {
    method: 'PUT',
    token,
    body: { organizationId: dept.id },
  });
  results.push({
    step: 'assign-user-department',
    ok: assignedToDept?.organizationId === dept.id,
    organizationId: assignedToDept?.organizationId,
  });
  let deleteDeptWithUsersBlocked = false;
  try {
    await req(`/organizations/${dept.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteDeptWithUsersBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-department-with-users-blocked',
    ok: deleteDeptWithUsersBlocked,
  });

  await req(`/users/${viewerUser.id}`, {
    method: 'PUT',
    token,
    body: { organizationId: null },
  });
  await req(`/organizations/${dept.id}`, { method: 'DELETE', token });
  const orgsAfterDeptDelete = await req('/organizations', { token });
  results.push({
    step: 'delete-department',
    ok: !orgsAfterDeptDelete.some((org) => org.id === dept.id),
  });

  const viewerRole = (await req('/roles?pageSize=100', { token })).find(
    (role) => role.code === 'viewer',
  );
  const provisionEmail = `smoke-user-${Date.now()}@silky.local`;
  const provisionPassword = 'smoke123456';
  const provisioned = await req('/users', {
    method: 'POST',
    token,
    body: {
      email: provisionEmail,
      displayName: 'Smoke User',
      password: provisionPassword,
      roleIds: viewerRole?.id ? [viewerRole.id] : [],
    },
  });
  results.push({
    step: 'create-user',
    ok:
      Boolean(provisioned?.id) &&
      provisioned.email === provisionEmail &&
      provisioned.isActive === true,
    id: provisioned?.id,
  });

  const provisionLogin = await req('/auth/login', {
    method: 'POST',
    body: {
      email: provisionEmail,
      password: provisionPassword,
      tenantSlug: 'demo',
    },
  });
  results.push({
    step: 'provisioned-user-login',
    ok: Boolean(provisionLogin?.accessToken),
  });

  const deactivated = await req(`/users/${provisioned.id}`, {
    method: 'PUT',
    token,
    body: { isActive: false },
  });
  results.push({
    step: 'deactivate-user',
    ok: deactivated?.isActive === false,
  });

  let deactivatedLoginBlocked = false;
  try {
    await req('/auth/login', {
      method: 'POST',
      body: {
        email: provisionEmail,
        password: provisionPassword,
        tenantSlug: 'demo',
      },
    });
  } catch (error) {
    deactivatedLoginBlocked = error.status === 401;
  }
  results.push({
    step: 'deactivated-user-login-forbidden',
    ok: deactivatedLoginBlocked,
  });

  const reactivated = await req(`/users/${provisioned.id}`, {
    method: 'PUT',
    token,
    body: { isActive: true },
  });
  const resetPassword = 'smoke654321';
  await req(`/users/${provisioned.id}/password`, {
    method: 'PUT',
    token,
    body: { password: resetPassword },
  });
  const loginAfterReset = await req('/auth/login', {
    method: 'POST',
    body: {
      email: provisionEmail,
      password: resetPassword,
      tenantSlug: 'demo',
    },
  });
  results.push({
    step: 'reactivate-set-password-login',
    ok: reactivated?.isActive === true && Boolean(loginAfterReset?.accessToken),
  });

  return { token };
}
