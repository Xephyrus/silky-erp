const API = process.env.SILKY_API_URL ?? 'http://127.0.0.1:3333/api/v1';

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json?.data ?? json;
}

async function reqPaged(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${opts.method ?? 'GET'} ${path} -> ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return { items: json?.data ?? [], meta: json?.meta ?? null };
}

const results = [];

try {
  const unauth = await fetch(`${API}/items`);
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

  const roles = await req('/roles', { token: sessionToken });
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
  const rolesAfterDelete = await req('/roles', { token: sessionToken });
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

  const users = await req('/users', { token });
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
  const usersAfterOrg = await req('/users', { token });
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

  const viewerRole = (await req('/roles', { token })).find((role) => role.code === 'viewer');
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
    ok: Boolean(provisioned?.id) && provisioned.email === provisionEmail && provisioned.isActive === true,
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

  const item = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `SKU-${Date.now()}`, name: 'Smoke Yarn', unit: 'kg' },
  });
  results.push({ step: 'create-item', ok: Boolean(item.id), id: item.id });

  const updatedItem = await req(`/items/${item.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Yarn Updated' },
  });
  const fetchedItem = await req(`/items/${item.id}`, { token });
  results.push({
    step: 'update-get-item',
    ok: updatedItem.name === 'Smoke Yarn Updated' && fetchedItem.name === 'Smoke Yarn Updated',
    name: fetchedItem.name,
  });

  const warehouses = await req('/warehouses', { token });
  let warehouse = warehouses.find((w) => w.code === 'MAIN') ?? warehouses[0];
  results.push({ step: 'warehouse', ok: Boolean(warehouse?.id), id: warehouse?.id });

  let secondary = warehouses.find((w) => w.id !== warehouse.id);
  if (!secondary) {
    secondary = await req('/warehouses', {
      method: 'POST',
      token,
      body: { code: `SEC-${Date.now()}`, name: 'Smoke Secondary' },
    });
  }
  results.push({
    step: 'secondary-warehouse',
    ok: Boolean(secondary?.id) && secondary.id !== warehouse.id,
    id: secondary?.id,
  });

  const softStamp = Date.now();
  const softItemSku = `SOFT-SKU-${softStamp}`;
  const softWhCode = `SOFT-WH-${softStamp}`;
  const softVendorCode = `SOFT-V-${softStamp}`;
  const softCustomerCode = `SOFT-C-${softStamp}`;
  const softItem = await req('/items', {
    method: 'POST',
    token,
    body: { sku: softItemSku, name: 'Soft Delete Item', unit: 'kg' },
  });
  const softWarehouse = await req('/warehouses', {
    method: 'POST',
    token,
    body: { code: softWhCode, name: 'Soft Delete Warehouse' },
  });
  const softVendor = await req('/vendors', {
    method: 'POST',
    token,
    body: { code: softVendorCode, name: 'Soft Delete Vendor' },
  });
  const softCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: { code: softCustomerCode, name: 'Soft Delete Customer' },
  });
  await req(`/items/${softItem.id}`, { method: 'DELETE', token });
  await req(`/warehouses/${softWarehouse.id}`, { method: 'DELETE', token });
  await req(`/vendors/${softVendor.id}`, { method: 'DELETE', token });
  await req(`/customers/${softCustomer.id}`, { method: 'DELETE', token });
  const [itemsAfterSoft, warehousesAfterSoft, vendorsAfterSoft, customersAfterSoft] =
    await Promise.all([
      req('/items', { token }),
      req('/warehouses', { token }),
      req('/vendors', { token }),
      req('/customers', { token }),
    ]);
  results.push({
    step: 'soft-delete-masters',
    ok:
      !itemsAfterSoft.some((row) => row.id === softItem.id) &&
      !warehousesAfterSoft.some((row) => row.id === softWarehouse.id) &&
      !vendorsAfterSoft.some((row) => row.id === softVendor.id) &&
      !customersAfterSoft.some((row) => row.id === softCustomer.id),
  });

  let reuseItemBlocked = false;
  try {
    await req('/items', {
      method: 'POST',
      token,
      body: { sku: softItemSku, name: 'Reuse Soft Item', unit: 'kg' },
    });
  } catch (error) {
    reuseItemBlocked = error.status === 400;
  }
  let reuseWarehouseBlocked = false;
  try {
    await req('/warehouses', {
      method: 'POST',
      token,
      body: { code: softWhCode, name: 'Reuse Soft Warehouse' },
    });
  } catch (error) {
    reuseWarehouseBlocked = error.status === 400;
  }
  let reuseVendorBlocked = false;
  try {
    await req('/vendors', {
      method: 'POST',
      token,
      body: { code: softVendorCode, name: 'Reuse Soft Vendor' },
    });
  } catch (error) {
    reuseVendorBlocked = error.status === 400;
  }
  let reuseCustomerBlocked = false;
  try {
    await req('/customers', {
      method: 'POST',
      token,
      body: { code: softCustomerCode, name: 'Reuse Soft Customer' },
    });
  } catch (error) {
    reuseCustomerBlocked = error.status === 400;
  }
  results.push({
    step: 'soft-delete-code-reuse-blocked',
    ok:
      reuseItemBlocked &&
      reuseWarehouseBlocked &&
      reuseVendorBlocked &&
      reuseCustomerBlocked,
  });

  const deletedOnlyBeforeRestore = await req('/items?deletedOnly=true', { token });
  results.push({
    step: 'list-deleted-only-items',
    ok: deletedOnlyBeforeRestore.some((row) => row.id === softItem.id),
  });

  const restoredItem = await req(`/items/${softItem.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredWarehouse = await req(`/warehouses/${softWarehouse.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredVendor = await req(`/vendors/${softVendor.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredCustomer = await req(`/customers/${softCustomer.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const [itemsAfterRestore, deletedOnlyAfterRestore] = await Promise.all([
    req('/items', { token }),
    req('/items?deletedOnly=true', { token }),
  ]);
  results.push({
    step: 'restore-soft-deleted-masters',
    ok:
      Boolean(restoredItem?.id) &&
      Boolean(restoredWarehouse?.id) &&
      Boolean(restoredVendor?.id) &&
      Boolean(restoredCustomer?.id) &&
      itemsAfterRestore.some((row) => row.id === softItem.id) &&
      !deletedOnlyAfterRestore.some((row) => row.id === softItem.id),
  });

  let restoreActiveBlocked = false;
  try {
    await req(`/items/${softItem.id}/restore`, { method: 'POST', token, body: {} });
  } catch (error) {
    restoreActiveBlocked = error.status === 400;
  }
  results.push({
    step: 'restore-active-item-blocked',
    ok: restoreActiveBlocked,
  });

  // Soft-delete again so unique codes stay reserved without cluttering active pickers.
  await req(`/items/${softItem.id}`, { method: 'DELETE', token });
  await req(`/warehouses/${softWarehouse.id}`, { method: 'DELETE', token });
  await req(`/vendors/${softVendor.id}`, { method: 'DELETE', token });
  await req(`/customers/${softCustomer.id}`, { method: 'DELETE', token });

  const vendor = await req('/vendors', {
    method: 'POST',
    token,
    body: { code: `V-${Date.now()}`, name: 'Smoke Vendor' },
  });
  const updatedVendor = await req(`/vendors/${vendor.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Vendor Updated' },
  });
  results.push({
    step: 'update-vendor',
    ok: updatedVendor.name === 'Smoke Vendor Updated',
    name: updatedVendor.name,
  });

  const customer = await req('/customers', {
    method: 'POST',
    token,
    body: { code: `C-${Date.now()}`, name: 'Smoke Customer' },
  });
  const updatedCustomer = await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Customer Updated' },
  });
  results.push({
    step: 'update-customer',
    ok: updatedCustomer.name === 'Smoke Customer Updated',
    name: updatedCustomer.name,
  });

  const draftCancelPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  results.push({
    step: 'create-po-draft',
    ok: draftCancelPo.status === 'DRAFT',
    status: draftCancelPo.status,
  });

  let deleteVendorOpenPoBlocked = false;
  try {
    await req(`/vendors/${vendor.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteVendorOpenPoBlocked = error.status === 400;
  }
  let deleteItemOpenPoBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemOpenPoBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-open-po-blocked',
    ok: deleteVendorOpenPoBlocked && deleteItemOpenPoBlocked,
  });

  const updatedDraftPo = await req(`/purchase-orders/${draftCancelPo.id}`, {
    method: 'PUT',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        { itemId: item.id, quantity: 3, unitPrice: 2.5 },
        { itemId: item.id, quantity: 1, unitPrice: 9 },
      ],
    },
  });
  results.push({
    step: 'update-po-draft-lines',
    ok:
      updatedDraftPo.status === 'DRAFT' &&
      updatedDraftPo.lines?.length === 2 &&
      Number(updatedDraftPo.lines[0]?.quantity) === 3,
    lines: updatedDraftPo.lines?.length,
  });

  const cancelledPo = await req(`/purchase-orders/${draftCancelPo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-po-draft',
    ok: cancelledPo.status === 'CANCELLED',
    status: cancelledPo.status,
  });

  let updateCancelledPoBlocked = false;
  try {
    await req(`/purchase-orders/${draftCancelPo.id}`, {
      method: 'PUT',
      token,
      body: { lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }] },
    });
  } catch (error) {
    updateCancelledPoBlocked = error.status === 400;
  }
  results.push({
    step: 'update-non-draft-po-blocked',
    ok: updateCancelledPoBlocked,
  });

  const draftDeletePo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-orders/${draftDeletePo.id}`, { method: 'DELETE', token });
  const poListAfterDelete = await reqPaged('/purchase-orders?page=1&pageSize=100', { token });
  results.push({
    step: 'delete-po-draft',
    ok:
      Boolean(draftDeletePo?.id) &&
      !poListAfterDelete.items.some((row) => row.id === draftDeletePo.id) &&
      typeof poListAfterDelete.meta?.total === 'number',
    total: poListAfterDelete.meta?.total,
  });

  let deleteSubmittedPoBlocked = false;
  try {
    const tmp = await req('/purchase-orders', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
      },
    });
    await req(`/purchase-orders/${tmp.id}/submit`, { method: 'POST', token });
    await req(`/purchase-orders/${tmp.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteSubmittedPoBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-non-draft-po-blocked',
    ok: deleteSubmittedPoBlocked,
  });

  const po = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 10, unitPrice: 12.5 }],
    },
  });
  results.push({ step: 'create-po', ok: po.status === 'DRAFT', id: po.id });

  const poNumberNeedle = String(po.number).slice(-6);
  const poByNumber = await reqPaged(
    `/purchase-orders?number=${encodeURIComponent(poNumberNeedle)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'purchase-orders-filter-number',
    ok: poByNumber.items.some((row) => row.id === po.id),
    number: po.number,
  });

  const poByVendor = await reqPaged(
    `/purchase-orders?vendorId=${encodeURIComponent(vendor.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'purchase-orders-filter-vendor',
    ok:
      poByVendor.items.length > 0 &&
      poByVendor.items.every((row) => row.vendorId === vendor.id) &&
      poByVendor.items.some((row) => row.id === po.id),
    count: poByVendor.items.length,
  });

  let invalidPoStatusBlocked = false;
  try {
    await req('/purchase-orders?status=NOT_A_STATUS', { token });
  } catch (error) {
    invalidPoStatusBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-orders-invalid-status-blocked',
    ok: invalidPoStatusBlocked,
  });

  const submitted = await req(`/purchase-orders/${po.id}/submit`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'submit-po',
    ok: submitted.status === 'SUBMITTED',
    status: submitted.status,
  });

  const received = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'receive-po',
    ok: received.status === 'RECEIVED',
    status: received.status,
  });

  let cancelReceivedBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelReceivedBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-received-po-blocked',
    ok: cancelReceivedBlocked,
  });

  const stockAfterReceive = await req('/stock-levels', { token });
  const level = stockAfterReceive.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'stock-after-receive',
    ok: Number(level?.quantity) === 10,
    quantity: level?.quantity,
  });

  const poLineId = received.lines?.[0]?.id;
  const partialUnreceive = await req(`/purchase-orders/${po.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: poLineId, quantity: 4 }],
    },
  });
  const stockAfterPartialUnreceive = await req('/stock-levels', { token });
  const levelAfterPartialUnreceive = stockAfterPartialUnreceive.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'unreceive-po-partial',
    ok:
      partialUnreceive.status === 'PARTIALLY_RECEIVED' &&
      Number(partialUnreceive.lines?.[0]?.receivedQuantity) === 6 &&
      Number(levelAfterPartialUnreceive?.quantity) === 6,
    status: partialUnreceive.status,
    quantity: levelAfterPartialUnreceive?.quantity,
  });

  let unreceiveOverBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: poLineId, quantity: 99 }],
      },
    });
  } catch (error) {
    unreceiveOverBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-po-over-blocked',
    ok: unreceiveOverBlocked,
  });

  const fullUnreceive = await req(`/purchase-orders/${po.id}/unreceive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterFullUnreceive = await req('/stock-levels', { token });
  const levelAfterFullUnreceive = stockAfterFullUnreceive.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'unreceive-po-full',
    ok:
      fullUnreceive.status === 'SUBMITTED' &&
      Number(fullUnreceive.lines?.[0]?.receivedQuantity) === 0 &&
      Number(levelAfterFullUnreceive?.quantity) === 0,
    status: fullUnreceive.status,
  });

  let unreceiveSubmittedBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreceiveSubmittedBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-submitted-blocked',
    ok: unreceiveSubmittedBlocked,
  });

  const rereceived = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'rereceive-po-after-unreceive',
    ok: rereceived.status === 'RECEIVED' && Number(rereceived.lines?.[0]?.receivedQuantity) === 10,
    status: rereceived.status,
  });

  let deleteItemWithStockBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemWithStockBlocked = error.status === 400;
  }
  let deleteWarehouseWithStockBlocked = false;
  try {
    await req(`/warehouses/${warehouse.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteWarehouseWithStockBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-stock-blocked',
    ok: deleteItemWithStockBlocked && deleteWarehouseWithStockBlocked,
  });

  let adjustMissingReasonBlocked = false;
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: { itemId: item.id, warehouseId: warehouse.id, quantity: 1 },
    });
  } catch (error) {
    adjustMissingReasonBlocked = error.status === 400;
  }
  results.push({
    step: 'stock-adjust-missing-reason-blocked',
    ok: adjustMissingReasonBlocked,
  });

  const adjustReason = 'smoke cycle count';
  const adjusted = await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      quantity: 5,
      reason: adjustReason,
    },
  });
  results.push({
    step: 'stock-adjust-plus',
    ok: Number(adjusted.quantity) === 15,
    quantity: adjusted.quantity,
  });

  const levelsFiltered = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'stock-levels-filter-item-warehouse',
    ok:
      Array.isArray(levelsFiltered) &&
      levelsFiltered.length === 1 &&
      levelsFiltered[0]?.itemId === item.id &&
      levelsFiltered[0]?.warehouseId === warehouse.id &&
      Number(levelsFiltered[0]?.quantity) === 15,
    quantity: levelsFiltered[0]?.quantity,
  });

  const movementsPaged = await reqPaged('/stock-movements?page=1&pageSize=20', { token });
  const movements = movementsPaged.items;
  const hasInbound = movements.some(
    (row) => row.itemId === item.id && row.type === 'INBOUND',
  );
  const adjustmentRow = movements.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.type === 'ADJUSTMENT',
  );
  results.push({
    step: 'stock-movements-after-receive-adjust',
    ok:
      Array.isArray(movements) &&
      hasInbound &&
      Boolean(adjustmentRow) &&
      adjustmentRow?.reason === adjustReason &&
      Boolean(movementsPaged.meta?.total >= 2),
    hasInbound,
    hasAdjustment: Boolean(adjustmentRow),
    reason: adjustmentRow?.reason,
    count: Array.isArray(movements) ? movements.length : 0,
    total: movementsPaged.meta?.total,
  });

  const inboundFiltered = await reqPaged(
    `/stock-movements?type=INBOUND&itemId=${encodeURIComponent(item.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'stock-movements-filter-inbound',
    ok:
      inboundFiltered.items.length > 0 &&
      inboundFiltered.items.every(
        (row) => row.type === 'INBOUND' && row.itemId === item.id,
      ),
    count: inboundFiltered.items.length,
  });

  let invalidMovementTypeBlocked = false;
  try {
    await req('/stock-movements?type=NOT_A_TYPE', { token });
  } catch (error) {
    invalidMovementTypeBlocked = error.status === 400;
  }
  results.push({
    step: 'stock-movements-invalid-type-blocked',
    ok: invalidMovementTypeBlocked,
  });

  const transferred = await req('/stock-transfers', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      quantity: 3,
    },
  });
  results.push({
    step: 'stock-transfer',
    ok:
      Number(transferred.from?.quantity) === 12 &&
      Number(transferred.to?.quantity) === 3,
    from: transferred.from?.quantity,
    to: transferred.to?.quantity,
  });

  const so = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 20 }],
    },
  });
  results.push({ step: 'create-so', ok: so.status === 'DRAFT', id: so.id });

  const soNumberNeedle = String(so.number).slice(-6);
  const soByNumber = await reqPaged(
    `/sales-orders?number=${encodeURIComponent(soNumberNeedle)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'sales-orders-filter-number',
    ok: soByNumber.items.some((row) => row.id === so.id),
    number: so.number,
  });

  const soByCustomer = await reqPaged(
    `/sales-orders?customerId=${encodeURIComponent(customer.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'sales-orders-filter-customer',
    ok:
      soByCustomer.items.length > 0 &&
      soByCustomer.items.every((row) => row.customerId === customer.id) &&
      soByCustomer.items.some((row) => row.id === so.id),
    count: soByCustomer.items.length,
  });

  let invalidSoStatusBlocked = false;
  try {
    await req('/sales-orders?status=NOT_A_STATUS', { token });
  } catch (error) {
    invalidSoStatusBlocked = error.status === 400;
  }
  results.push({
    step: 'sales-orders-invalid-status-blocked',
    ok: invalidSoStatusBlocked,
  });

  let deleteCustomerOpenSoBlocked = false;
  try {
    await req(`/customers/${customer.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteCustomerOpenSoBlocked = error.status === 400;
  }
  let deleteItemOpenSoBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemOpenSoBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-open-so-blocked',
    ok: deleteCustomerOpenSoBlocked && deleteItemOpenSoBlocked,
  });

  const updatedDraftSo = await req(`/sales-orders/${so.id}`, {
    method: 'PUT',
    token,
    body: {
      customerId: customer.id,
      lines: [
        { itemId: item.id, quantity: 2, unitPrice: 18 },
        { itemId: item.id, quantity: 2, unitPrice: 22 },
      ],
    },
  });
  results.push({
    step: 'update-so-draft-lines',
    ok:
      updatedDraftSo.status === 'DRAFT' &&
      updatedDraftSo.lines?.length === 2 &&
      Number(updatedDraftSo.lines[0]?.quantity) === 2,
    lines: updatedDraftSo.lines?.length,
  });

  const confirmed = await req(`/sales-orders/${so.id}/confirm`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'confirm-so',
    ok: confirmed.status === 'CONFIRMED',
    status: confirmed.status,
  });

  let updateConfirmedSoBlocked = false;
  try {
    await req(`/sales-orders/${so.id}`, {
      method: 'PUT',
      token,
      body: { lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }] },
    });
  } catch (error) {
    updateConfirmedSoBlocked = error.status === 400;
  }
  results.push({
    step: 'update-non-draft-so-blocked',
    ok: updateConfirmedSoBlocked,
  });

  const shipped = await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'ship-so',
    ok: shipped.status === 'SHIPPED',
    status: shipped.status,
  });

  const stockAfterShip = await req('/stock-levels', { token });
  const level2 = stockAfterShip.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'stock-after-ship',
    ok: Number(level2?.quantity) === 8,
    quantity: level2?.quantity,
  });

  const soLineId = shipped.lines?.[0]?.id;
  const partialUnship = await req(`/sales-orders/${so.id}/unship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: soLineId, quantity: 2 }],
    },
  });
  const stockAfterPartialUnship = await req('/stock-levels', { token });
  const levelAfterPartialUnship = stockAfterPartialUnship.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'unship-so-partial',
    ok:
      partialUnship.status === 'PARTIALLY_SHIPPED' &&
      Number(partialUnship.lines?.find((line) => line.id === soLineId)?.shippedQuantity) === 0 &&
      Number(levelAfterPartialUnship?.quantity) === 10,
    status: partialUnship.status,
    quantity: levelAfterPartialUnship?.quantity,
  });

  let unshipOverBlocked = false;
  try {
    await req(`/sales-orders/${so.id}/unship`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: soLineId, quantity: 99 }],
      },
    });
  } catch (error) {
    unshipOverBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-so-over-blocked',
    ok: unshipOverBlocked,
  });

  const fullUnship = await req(`/sales-orders/${so.id}/unship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterFullUnship = await req('/stock-levels', { token });
  const levelAfterFullUnship = stockAfterFullUnship.find(
    (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
  );
  results.push({
    step: 'unship-so-full',
    ok:
      fullUnship.status === 'CONFIRMED' &&
      Number(fullUnship.lines?.[0]?.shippedQuantity) === 0 &&
      Number(levelAfterFullUnship?.quantity) === 12,
    status: fullUnship.status,
  });

  let unshipConfirmedBlocked = false;
  try {
    await req(`/sales-orders/${so.id}/unship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unshipConfirmedBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-confirmed-blocked',
    ok: unshipConfirmedBlocked,
  });

  const reshipped = await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'reship-so-after-unship',
    ok:
      reshipped.status === 'SHIPPED' &&
      reshipped.lines?.every(
        (line) => Number(line.shippedQuantity) === Number(line.quantity),
      ),
    status: reshipped.status,
  });

  const itemB = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `SKU-B-${Date.now()}`, name: 'Smoke Yarn B', unit: 'kg' },
  });
  const multiPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        { itemId: item.id, quantity: 10, unitPrice: 1 },
        { itemId: itemB.id, quantity: 6, unitPrice: 2 },
      ],
    },
  });
  results.push({
    step: 'create-multi-line-po',
    ok: multiPo.status === 'DRAFT' && multiPo.lines?.length === 2,
    lines: multiPo.lines?.length,
  });
  await req(`/purchase-orders/${multiPo.id}/submit`, { method: 'POST', token });
  const lineA = multiPo.lines[0];
  const lineB = multiPo.lines[1];
  const partialPo = await req(`/purchase-orders/${multiPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: lineA.id, quantity: 4 }],
    },
  });
  results.push({
    step: 'partial-receive-po',
    ok:
      partialPo.status === 'PARTIALLY_RECEIVED' &&
      Number(partialPo.lines?.find((l) => l.id === lineA.id)?.receivedQuantity) === 4,
    status: partialPo.status,
  });
  const completePo = await req(`/purchase-orders/${multiPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        { lineId: lineA.id, quantity: 6 },
        { lineId: lineB.id, quantity: 6 },
      ],
    },
  });
  results.push({
    step: 'complete-receive-po',
    ok: completePo.status === 'RECEIVED',
    status: completePo.status,
  });

  const multiSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [
        { itemId: item.id, quantity: 5, unitPrice: 1 },
        { itemId: itemB.id, quantity: 3, unitPrice: 2 },
      ],
    },
  });
  await req(`/sales-orders/${multiSo.id}/confirm`, { method: 'POST', token });
  const soLineA = multiSo.lines[0];
  const soLineB = multiSo.lines[1];
  const partialSo = await req(`/sales-orders/${multiSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: soLineA.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'partial-ship-so',
    ok:
      partialSo.status === 'PARTIALLY_SHIPPED' &&
      Number(partialSo.lines?.find((l) => l.id === soLineA.id)?.shippedQuantity) === 2,
    status: partialSo.status,
  });
  const completeSo = await req(`/sales-orders/${multiSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        { lineId: soLineA.id, quantity: 3 },
        { lineId: soLineB.id, quantity: 3 },
      ],
    },
  });
  results.push({
    step: 'complete-ship-so',
    ok: completeSo.status === 'SHIPPED',
    status: completeSo.status,
  });

  let overshipBlocked = false;
  try {
    const so2 = await req('/sales-orders', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 100, unitPrice: 1 }],
      },
    });
    await req(`/sales-orders/${so2.id}/confirm`, { method: 'POST', token });
    await req(`/sales-orders/${so2.id}/ship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    overshipBlocked = error.status === 409 || error.status === 400;
    results.push({
      step: 'insufficient-stock',
      ok: overshipBlocked,
      status: error.status,
      code: error.body?.code,
    });
  }

  if (!results.some((row) => row.step === 'insufficient-stock')) {
    results.push({ step: 'insufficient-stock', ok: false });
  }

  const allOk = results.every((row) => row.ok);
  console.log(JSON.stringify({ ok: allOk, results }, null, 2));
  process.exit(allOk ? 0 : 1);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: error.message,
        status: error.status,
        body: error.body,
        results,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}
