const API = process.env.SILKY_API_URL ?? 'http://127.0.0.1:3333/api/v1';
const REQUEST_TIMEOUT_MS = Number(process.env.SMOKE_REQUEST_TIMEOUT_MS ?? 60_000);

async function req(path, { method = 'GET', token, body } = {}) {
  if (process.env.SMOKE_DEBUG === '1') console.error(`[smoke] ${method} ${path}`);
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  if (process.env.SMOKE_DEBUG === '1') {
    console.error(`[smoke] ${opts.method ?? 'GET'} ${path}`);
  }
  const headers = { 'content-type': 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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

/** Sum on-hand across bin/lot slices for item (+ optional warehouse). */
function sumStockQty(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.quantity), 0);
}

function sumStockReserved(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.reservedQuantity ?? 0), 0);
}

function sumStockAvailable(levels, itemId, warehouseId) {
  return levels
    .filter(
      (row) =>
        row.itemId === itemId &&
        (warehouseId == null || row.warehouseId === warehouseId),
    )
    .reduce((sum, row) => sum + Number(row.availableQuantity ?? 0), 0);
}

function findSlice(levels, itemId, warehouseId, binId, lotCode) {
  return (Array.isArray(levels) ? levels : []).find(
    (row) =>
      row.itemId === itemId &&
      row.warehouseId === warehouseId &&
      row.binId === binId &&
      (row.lotCode ?? '') === (lotCode ?? ''),
  );
}

/** Prefer API body.message when req() throws (Error.message is only METHOD path -> status). */
function apiErrorMessage(error) {
  const bodyMsg = error?.body?.message;
  if (typeof bodyMsg === 'string' && bodyMsg.trim()) return bodyMsg;
  if (Array.isArray(bodyMsg) && bodyMsg.length) return bodyMsg.join('; ');
  return String(error?.message || '');
}

async function findPendingApproval(token, documentType, documentId) {
  const listed = await reqPaged(
    `/approval-requests?status=PENDING&documentType=${encodeURIComponent(documentType)}&documentId=${encodeURIComponent(documentId)}&pageSize=10`,
    { token },
  );
  const pending = (listed.items ?? []).find(
    (row) => row.documentType === documentType && row.documentId === documentId,
  );
  if (!pending) {
    throw new Error(`No PENDING approval for ${documentType} ${documentId}`);
  }
  return pending;
}

async function approveDocument(token, documentType, documentId, body = {}) {
  const pending = await findPendingApproval(token, documentType, documentId);
  return req(`/approval-requests/${pending.id}/approve`, {
    method: 'POST',
    token,
    body,
  });
}

/** Reject leftover PENDING approvals so flow upsert is allowed. */
async function clearPendingApprovals(token, documentType) {
  const listed = await reqPaged(
    `/approval-requests?status=PENDING&documentType=${encodeURIComponent(documentType)}&pageSize=50`,
    { token },
  );
  for (const row of listed.items ?? []) {
    await req(`/approval-requests/${row.id}/reject`, {
      method: 'POST',
      token,
      body: { decisionNote: 'smoke clear pending before flow change' },
    });
  }
}

async function submitAndApprovePurchaseOrder(token, poId) {
  const submitted = await req(`/purchase-orders/${poId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(`Expected PENDING_APPROVAL after PO submit, got ${submitted.status}`);
  }
  await approveDocument(token, 'PURCHASE_ORDER', poId);
  return req(`/purchase-orders/${poId}`, { token });
}

async function submitAndApproveSalesOrder(token, soId, warehouseId) {
  const submitted = await req(`/sales-orders/${soId}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId },
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(`Expected PENDING_APPROVAL after SO submit, got ${submitted.status}`);
  }
  await approveDocument(token, 'SALES_ORDER', soId);
  return req(`/sales-orders/${soId}`, { token });
}

async function submitAndApprovePurchaseReturn(token, returnId) {
  const submitted = await req(`/purchase-returns/${returnId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(`Expected PENDING_APPROVAL after PR submit, got ${submitted.status}`);
  }
  await approveDocument(token, 'PURCHASE_RETURN', returnId);
  return req(`/purchase-returns/${returnId}`, { token });
}

async function submitAndApproveSalesReturn(token, returnId, warehouseId) {
  const submitted = await req(`/sales-returns/${returnId}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId },
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(`Expected PENDING_APPROVAL after SR submit, got ${submitted.status}`);
  }
  await approveDocument(token, 'SALES_RETURN', returnId);
  return req(`/sales-returns/${returnId}`, { token });
}

async function submitAndApproveStockTransfer(token, transferId) {
  const submitted = await req(`/stock-transfer-orders/${transferId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(
      `Expected PENDING_APPROVAL after transfer submit, got ${submitted.status}`,
    );
  }
  await approveDocument(token, 'STOCK_TRANSFER', transferId);
  return req(`/stock-transfer-orders/${transferId}`, { token });
}

async function submitAndApproveWorkOrder(token, workOrderId) {
  const submitted = await req(`/work-orders/${workOrderId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(`Expected PENDING_APPROVAL after WO submit, got ${submitted.status}`);
  }
  await approveDocument(token, 'WORK_ORDER', workOrderId);
  return req(`/work-orders/${workOrderId}`, { token });
}

async function submitAndApproveGlJournal(token, journalId) {
  const submitted = await req(`/gl/journals/${journalId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(
      `Expected PENDING_APPROVAL after GL journal submit, got ${submitted.status}`,
    );
  }
  await approveDocument(token, 'GL_JOURNAL', journalId);
  return req(`/gl/journals/${journalId}`, { token });
}

async function submitAndApproveSalesInvoice(token, invoiceId) {
  const submitted = await req(`/sales-invoices/${invoiceId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(
      `Expected PENDING_APPROVAL after sales invoice submit, got ${submitted.status}`,
    );
  }
  await approveDocument(token, 'SALES_INVOICE', invoiceId);
  return req(`/sales-invoices/${invoiceId}`, { token });
}

async function submitAndApprovePurchaseInvoice(token, invoiceId) {
  const submitted = await req(`/purchase-invoices/${invoiceId}/submit`, {
    method: 'POST',
    token,
  });
  if (submitted.status !== 'PENDING_APPROVAL') {
    throw new Error(
      `Expected PENDING_APPROVAL after purchase invoice submit, got ${submitted.status}`,
    );
  }
  await approveDocument(token, 'PURCHASE_INVOICE', invoiceId);
  return req(`/purchase-invoices/${invoiceId}`, { token });
}

/** Report every PENDING routing snapshot so FG complete is allowed. */
async function completeAllWorkOrderOperations(token, workOrderId) {
  const wo = await req(`/work-orders/${workOrderId}`, { token });
  let latest = wo;
  for (const op of wo.operations ?? []) {
    if (op.status !== 'PENDING') continue;
    latest = await req(
      `/work-orders/${workOrderId}/operations/${op.id}/complete`,
      { method: 'POST', token },
    );
  }
  return latest;
}

/** Inclusive total → tax/net at 4dp (matches GlService.splitInclusiveTax). */
function splitInclusiveTax(totalAmount, rate) {
  const total = Math.round(Number(totalAmount) * 10000) / 10000;
  if (!rate || rate <= 0 || total <= 0) {
    return { taxAmount: 0, netAmount: total };
  }
  const taxAmount = Math.round(((total * rate) / (1 + rate)) * 10000) / 10000;
  const netAmount = Math.round((total - taxAmount) * 10000) / 10000;
  return { taxAmount, netAmount };
}

const results = [];

try {
  const unauth = await fetch(`${API}/items`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
    body: {
      sku: `SKU-${Date.now()}`,
      name: 'Smoke Yarn',
      unit: 'kg',
      category: 'yarn',
      safetyStock: 2,
      reorderPoint: 5,
    },
  });
  results.push({
    step: 'create-item',
    ok:
      Boolean(item.id) &&
      item.category === 'yarn' &&
      Number(item.safetyStock) === 2 &&
      Number(item.reorderPoint) === 5,
    id: item.id,
  });

  const updatedItem = await req(`/items/${item.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Yarn Updated', category: 'fiber', reorderPoint: 8 },
  });
  const fetchedItem = await req(`/items/${item.id}`, { token });
  results.push({
    step: 'update-get-item',
    ok:
      updatedItem.name === 'Smoke Yarn Updated' &&
      fetchedItem.name === 'Smoke Yarn Updated' &&
      fetchedItem.category === 'fiber' &&
      Number(fetchedItem.safetyStock) === 2 &&
      Number(fetchedItem.reorderPoint) === 8,
    name: fetchedItem.name,
  });

  let itemReorderInvalidBlocked = false;
  try {
    await req(`/items/${item.id}`, {
      method: 'PUT',
      token,
      body: { safetyStock: 10, reorderPoint: 3 },
    });
  } catch (error) {
    itemReorderInvalidBlocked = error.status === 400;
  }
  results.push({
    step: 'update-item-reorder-lt-safety-blocked',
    ok: itemReorderInvalidBlocked,
  });

  const warehouses = await req('/warehouses', { token });
  const fulfillmentWarehouses = (Array.isArray(warehouses) ? warehouses : []).filter(
    (w) => !w.isTransit && w.code !== 'IN_TRANSIT',
  );
  let warehouse =
    fulfillmentWarehouses.find((w) => w.code === 'MAIN') ?? fulfillmentWarehouses[0];
  results.push({ step: 'warehouse', ok: Boolean(warehouse?.id), id: warehouse?.id });

  let secondary = fulfillmentWarehouses.find((w) => w.id !== warehouse.id);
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

  const mainBins = await req(`/warehouses/${warehouse.id}/bins`, { token });
  const mainDefaultBin = Array.isArray(mainBins)
    ? mainBins.find((b) => Boolean(b.isDefault) && b.code === 'DEFAULT')
    : undefined;
  results.push({
    step: 'warehouse-default-bin',
    ok: Boolean(mainDefaultBin?.id) && Array.isArray(mainBins) && mainBins.length >= 1,
    binId: mainDefaultBin?.id,
    bins: Array.isArray(mainBins) ? mainBins.length : 0,
  });
  const extraBin = await req(`/warehouses/${warehouse.id}/bins`, {
    method: 'POST',
    token,
    body: { code: `BIN-${Date.now()}`, name: 'Smoke Bin A' },
  });
  results.push({
    step: 'warehouse-bin-create',
    ok: Boolean(extraBin?.id) && extraBin.isDefault === false,
    binId: extraBin?.id,
  });
  let deleteDefaultBinBlocked = false;
  if (mainDefaultBin?.id) {
    try {
      await req(`/warehouses/${warehouse.id}/bins/${mainDefaultBin.id}`, {
        method: 'DELETE',
        token,
      });
    } catch (error) {
      deleteDefaultBinBlocked = error.status === 400;
    }
  }
  results.push({
    step: 'warehouse-default-bin-delete-blocked',
    ok: deleteDefaultBinBlocked,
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
    body: {
      code: `V-${Date.now()}`,
      name: 'Smoke Vendor',
      contactName: 'Vendor Contact',
      contactPhone: '10086',
      address: 'Vendor Street 1',
    },
  });
  const updatedVendor = await req(`/vendors/${vendor.id}`, {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke Vendor Updated',
      contactEmail: 'vendor@smoke.local',
      address: 'Vendor Street 2',
    },
  });
  const fetchedVendor = await req(`/vendors/${vendor.id}`, { token });
  results.push({
    step: 'update-vendor',
    ok:
      updatedVendor.name === 'Smoke Vendor Updated' &&
      fetchedVendor.contactName === 'Vendor Contact' &&
      fetchedVendor.contactEmail === 'vendor@smoke.local' &&
      fetchedVendor.address === 'Vendor Street 2',
    name: updatedVendor.name,
  });

  const customer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `C-${Date.now()}`,
      name: 'Smoke Customer',
      contactName: 'Customer Contact',
      contactPhone: '10010',
      address: 'Customer Ave 1',
    },
  });
  const updatedCustomer = await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke Customer Updated',
      contactEmail: 'customer@smoke.local',
      address: 'Customer Ave 2',
    },
  });
  const fetchedCustomer = await req(`/customers/${customer.id}`, { token });
  results.push({
    step: 'update-customer',
    ok:
      updatedCustomer.name === 'Smoke Customer Updated' &&
      fetchedCustomer.contactName === 'Customer Contact' &&
      fetchedCustomer.contactEmail === 'customer@smoke.local' &&
      fetchedCustomer.address === 'Customer Ave 2',
    name: updatedCustomer.name,
  });

  const priceList = await req('/price-lists', {
    method: 'POST',
    token,
    body: {
      code: `PL-${Date.now()}`,
      name: 'Smoke Default List',
      isDefault: true,
      lines: [{ itemId: item.id, unitPrice: 19.5 }],
    },
  });
  results.push({
    step: 'create-default-price-list',
    ok:
      priceList.isDefault === true &&
      Number(priceList.lines?.[0]?.unitPrice) === 19.5,
    isDefault: priceList.isDefault,
  });

  const customerWithList = await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: {
      priceListId: priceList.id,
      creditLimit: 10,
    },
  });
  results.push({
    step: 'bind-customer-price-list-credit',
    ok:
      customerWithList.priceListId === priceList.id &&
      Number(customerWithList.creditLimit) === 10,
    priceListId: customerWithList.priceListId,
    creditLimit: customerWithList.creditLimit,
  });

  const resolvedPrice = await req('/sales-prices/resolve', {
    method: 'POST',
    token,
    body: { customerId: customer.id, itemId: item.id },
  });
  results.push({
    step: 'resolve-sales-price',
    ok:
      Number(resolvedPrice.unitPrice) === 19.5 &&
      resolvedPrice.source === 'customer' &&
      resolvedPrice.priceListId === priceList.id,
    unitPrice: resolvedPrice.unitPrice,
    source: resolvedPrice.source,
  });

  const pricedSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-so-omit-unit-price',
    ok:
      pricedSo.status === 'DRAFT' &&
      Number(pricedSo.lines?.[0]?.unitPrice) === 19.5 &&
      Number(pricedSo.lines?.[0]?.quantity) === 2,
    unitPrice: pricedSo.lines?.[0]?.unitPrice,
  });

  let creditBlocked = false;
  let creditMessage = '';
  try {
    await req(`/sales-orders/${pricedSo.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', pricedSo.id);
  } catch (error) {
    creditBlocked = error.status === 400;
    creditMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'confirm-so-credit-limit-blocked',
    ok: creditBlocked && /credit limit|信用额度/i.test(creditMessage),
    message: creditMessage,
  });

  await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: null },
  });
  await req(`/sales-orders/${pricedSo.id}/cancel`, { method: 'POST', token });

  const quote = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      notes: 'smoke quote',
      lines: [{ itemId: item.id, quantity: 3, unitPrice: 17.5 }],
    },
  });
  results.push({
    step: 'create-sales-quote',
    ok: quote.status === 'DRAFT' && quote.lines?.length === 1,
    status: quote.status,
  });
  const sentQuote = await req(`/sales-quotes/${quote.id}/send`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'send-sales-quote',
    ok: sentQuote.status === 'SENT',
    status: sentQuote.status,
  });
  const acceptedQuote = await req(`/sales-quotes/${quote.id}/accept`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accept-sales-quote',
    ok: acceptedQuote.status === 'ACCEPTED',
    status: acceptedQuote.status,
  });
  const converted = await req(`/sales-quotes/${quote.id}/convert`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'convert-sales-quote',
    ok:
      converted.quote?.salesOrderId === converted.salesOrder?.id &&
      converted.salesOrder?.status === 'DRAFT' &&
      converted.salesOrder?.customerId === customer.id &&
      Number(converted.salesOrder?.lines?.[0]?.quantity) === 3 &&
      Number(converted.salesOrder?.lines?.[0]?.unitPrice) === 17.5,
    soStatus: converted.salesOrder?.status,
    unitPrice: converted.salesOrder?.lines?.[0]?.unitPrice,
  });
  let convertTwiceBlocked = false;
  try {
    await req(`/sales-quotes/${quote.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'convert-sales-quote-twice-blocked',
    ok: convertTwiceBlocked,
  });

  const rejectQuote = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-quotes/${rejectQuote.id}/send`, { method: 'POST', token });
  const rejected = await req(`/sales-quotes/${rejectQuote.id}/reject`, {
    method: 'POST',
    token,
  });
  let convertRejectedBlocked = false;
  try {
    await req(`/sales-quotes/${rejectQuote.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRejectedBlocked = error.status === 400;
  }
  results.push({
    step: 'reject-sales-quote-convert-blocked',
    ok: rejected.status === 'REJECTED' && convertRejectedBlocked,
    status: rejected.status,
  });

  const draftQuoteDelete = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-quotes/${draftQuoteDelete.id}`, { method: 'DELETE', token });
  let deletedQuoteGone = false;
  try {
    await req(`/sales-quotes/${draftQuoteDelete.id}`, { token });
  } catch (error) {
    deletedQuoteGone = error.status === 404;
  }
  results.push({
    step: 'delete-draft-sales-quote',
    ok: deletedQuoteGone,
  });

  const rfq = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      notes: 'smoke rfq',
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 11.25 }],
    },
  });
  results.push({
    step: 'create-purchase-rfq',
    ok:
      rfq.status === 'DRAFT' &&
      String(rfq.number).startsWith('RFQ-') &&
      rfq.lines?.length === 1,
    status: rfq.status,
  });
  const sentRfq = await req(`/purchase-rfqs/${rfq.id}/send`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'send-purchase-rfq',
    ok: sentRfq.status === 'SENT',
    status: sentRfq.status,
  });
  const acceptedRfq = await req(`/purchase-rfqs/${rfq.id}/accept`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accept-purchase-rfq',
    ok: acceptedRfq.status === 'ACCEPTED',
    status: acceptedRfq.status,
  });
  const convertedRfq = await req(`/purchase-rfqs/${rfq.id}/convert`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'convert-purchase-rfq',
    ok:
      convertedRfq.rfq?.purchaseOrderId === convertedRfq.purchaseOrder?.id &&
      convertedRfq.rfq?.status === 'ACCEPTED' &&
      convertedRfq.purchaseOrder?.status === 'DRAFT' &&
      convertedRfq.purchaseOrder?.vendorId === vendor.id &&
      Number(convertedRfq.purchaseOrder?.lines?.[0]?.quantity) === 4 &&
      Number(convertedRfq.purchaseOrder?.lines?.[0]?.unitPrice) === 11.25,
    poStatus: convertedRfq.purchaseOrder?.status,
    unitPrice: convertedRfq.purchaseOrder?.lines?.[0]?.unitPrice,
  });
  let convertRfqTwiceBlocked = false;
  try {
    await req(`/purchase-rfqs/${rfq.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRfqTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'convert-purchase-rfq-twice-blocked',
    ok: convertRfqTwiceBlocked,
  });

  const rejectRfq = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-rfqs/${rejectRfq.id}/send`, { method: 'POST', token });
  const rejectedRfq = await req(`/purchase-rfqs/${rejectRfq.id}/reject`, {
    method: 'POST',
    token,
  });
  let convertRejectedRfqBlocked = false;
  try {
    await req(`/purchase-rfqs/${rejectRfq.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRejectedRfqBlocked = error.status === 400;
  }
  results.push({
    step: 'reject-purchase-rfq-convert-blocked',
    ok: rejectedRfq.status === 'REJECTED' && convertRejectedRfqBlocked,
    status: rejectedRfq.status,
  });

  const draftRfqDelete = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-rfqs/${draftRfqDelete.id}`, { method: 'DELETE', token });
  let deletedRfqGone = false;
  try {
    await req(`/purchase-rfqs/${draftRfqDelete.id}`, { token });
  } catch (error) {
    deletedRfqGone = error.status === 404;
  }
  results.push({
    step: 'delete-draft-purchase-rfq',
    ok: deletedRfqGone,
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
  let submittedPoForDeleteBlock = null;
  try {
    const tmp = await req('/purchase-orders', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
      },
    });
    submittedPoForDeleteBlock = await req(`/purchase-orders/${tmp.id}/submit`, {
      method: 'POST',
      token,
    });
    await req(`/purchase-orders/${tmp.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteSubmittedPoBlocked = error.status === 400;
  }
  if (submittedPoForDeleteBlock?.id) {
    await req(`/purchase-orders/${submittedPoForDeleteBlock.id}/cancel`, {
      method: 'POST',
      token,
    });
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

  const submittedPending = await req(`/purchase-orders/${po.id}/submit`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'submit-po',
    ok: submittedPending.status === 'PENDING_APPROVAL',
    status: submittedPending.status,
  });

  let receiveBeforeApproveBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/receive`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        binId: mainDefaultBin.id,
        lotCode: 'LOT-SMOKE',
      },
    });
  } catch (error) {
    receiveBeforeApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'receive-po-before-approve-blocked',
    ok: receiveBeforeApproveBlocked,
  });

  await approveDocument(token, 'PURCHASE_ORDER', po.id);
  const submitted = await req(`/purchase-orders/${po.id}`, { token });
  results.push({
    step: 'approve-po',
    ok: submitted.status === 'SUBMITTED',
    status: submitted.status,
  });

  let rejectProbeOk = false;
  const rejectProbePo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-orders/${rejectProbePo.id}/submit`, { method: 'POST', token });
  const rejectPending = await findPendingApproval(
    token,
    'PURCHASE_ORDER',
    rejectProbePo.id,
  );
  const rejectedApproval = await req(
    `/approval-requests/${rejectPending.id}/reject`,
    {
      method: 'POST',
      token,
      body: { decisionNote: 'smoke reject' },
    },
  );
  const rejectProbeAfter = await req(`/purchase-orders/${rejectProbePo.id}`, { token });
  rejectProbeOk =
    rejectedApproval.status === 'REJECTED' && rejectProbeAfter.status === 'DRAFT';
  await req(`/purchase-orders/${rejectProbePo.id}`, { method: 'DELETE', token });
  results.push({
    step: 'reject-po-approval-reverts-draft',
    ok: rejectProbeOk,
    approvalStatus: rejectedApproval.status,
    poStatus: rejectProbeAfter.status,
  });

  const received = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
    },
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
  const qtyAfterReceive = sumStockQty(stockAfterReceive, item.id, warehouse.id);
  const lotSliceAfterReceive = stockAfterReceive.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.binId === mainDefaultBin.id &&
      row.lotCode === 'LOT-SMOKE',
  );
  results.push({
    step: 'stock-after-receive',
    ok: qtyAfterReceive === 10 && Number(lotSliceAfterReceive?.quantity) === 10,
    quantity: qtyAfterReceive,
    lotCode: lotSliceAfterReceive?.lotCode,
  });
  results.push({
    step: 'receive-po-lot-slice',
    ok: Boolean(lotSliceAfterReceive?.id) && Number(lotSliceAfterReceive?.quantity) === 10,
    binId: lotSliceAfterReceive?.binId,
    lotCode: lotSliceAfterReceive?.lotCode,
  });

  const lotsAfterReceive = await req(`/lots?itemId=${encodeURIComponent(item.id)}`, {
    token,
  });
  const ensuredLot = Array.isArray(lotsAfterReceive)
    ? lotsAfterReceive.find((row) => row.code === 'LOT-SMOKE')
    : null;
  results.push({
    step: 'lot-master-ensured-on-receive',
    ok: Boolean(ensuredLot?.id) && ensuredLot.status === 'ACTIVE',
    lotId: ensuredLot?.id,
    status: ensuredLot?.status,
  });

  const closedLot = await req('/lots', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      code: `LOT-CLOSED-${Date.now()}`,
      status: 'CLOSED',
      notes: 'smoke closed lot',
    },
  });
  results.push({
    step: 'create-closed-lot-master',
    ok: closedLot.status === 'CLOSED' && closedLot.itemId === item.id,
    status: closedLot.status,
  });

  let closedLotInboundBlocked = false;
  let closedLotInboundMessage = '';
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: {
        itemId: item.id,
        warehouseId: warehouse.id,
        binId: mainDefaultBin.id,
        lotCode: closedLot.code,
        quantity: 1,
        reason: 'smoke closed lot inbound',
      },
    });
  } catch (error) {
    closedLotInboundBlocked = error.status === 400;
    closedLotInboundMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'closed-lot-inbound-blocked',
    ok: closedLotInboundBlocked && /CLOSED/i.test(closedLotInboundMessage),
    message: closedLotInboundMessage,
  });

  let deleteLotWithStockBlocked = false;
  let deleteLotMessage = '';
  if (ensuredLot?.id) {
    try {
      await req(`/lots/${ensuredLot.id}`, { method: 'DELETE', token });
    } catch (error) {
      deleteLotWithStockBlocked = error.status === 400;
      deleteLotMessage = apiErrorMessage(error);
    }
  }
  results.push({
    step: 'delete-lot-with-stock-blocked',
    ok:
      Boolean(ensuredLot?.id) &&
      deleteLotWithStockBlocked &&
      /stock|reservation|库存|预留/i.test(deleteLotMessage),
    message: deleteLotMessage,
  });

  // Decoy lot: unreceive without slice must reverse LOT-SMOKE history, not FIFO this lot.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-OTHER',
      quantity: 7,
      reason: 'smoke decoy lot for unreceive reverse',
    },
  });

  let receiveWrongWarehouseBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/receive`, {
      method: 'POST',
      token,
      body: { warehouseId: secondary.id },
    });
  } catch (error) {
    receiveWrongWarehouseBlocked = error.status === 400;
  }
  results.push({
    step: 'receive-po-wrong-warehouse-blocked',
    ok: receiveWrongWarehouseBlocked && received.warehouseId === warehouse.id,
  });

  let unreceiveWrongWarehouseBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: secondary.id },
    });
  } catch (error) {
    unreceiveWrongWarehouseBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-po-wrong-warehouse-blocked',
    ok: unreceiveWrongWarehouseBlocked,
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
  const qtyAfterPartialUnreceive = sumStockQty(
    stockAfterPartialUnreceive,
    item.id,
    warehouse.id,
  );
  const lotSmokeAfterPartial = stockAfterPartialUnreceive.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.lotCode === 'LOT-SMOKE',
  );
  const lotOtherAfterPartial = stockAfterPartialUnreceive.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.lotCode === 'LOT-OTHER',
  );
  results.push({
    step: 'unreceive-po-partial',
    ok:
      partialUnreceive.status === 'PARTIALLY_RECEIVED' &&
      Number(partialUnreceive.lines?.[0]?.receivedQuantity) === 6 &&
      qtyAfterPartialUnreceive === 13 &&
      Number(lotSmokeAfterPartial?.quantity) === 6 &&
      Number(lotOtherAfterPartial?.quantity) === 7,
    status: partialUnreceive.status,
    quantity: qtyAfterPartialUnreceive,
    lotSmoke: lotSmokeAfterPartial?.quantity,
    lotOther: lotOtherAfterPartial?.quantity,
  });
  results.push({
    step: 'unreceive-po-preserves-other-lot',
    ok:
      Number(lotSmokeAfterPartial?.quantity) === 6 &&
      Number(lotOtherAfterPartial?.quantity) === 7,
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
  const qtyAfterFullUnreceive = sumStockQty(
    stockAfterFullUnreceive,
    item.id,
    warehouse.id,
  );
  const lotOtherAfterFullUnreceive = stockAfterFullUnreceive.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.lotCode === 'LOT-OTHER',
  );
  results.push({
    step: 'unreceive-po-full',
    ok:
      fullUnreceive.status === 'SUBMITTED' &&
      Number(fullUnreceive.lines?.[0]?.receivedQuantity) === 0 &&
      qtyAfterFullUnreceive === 7 &&
      Number(lotOtherAfterFullUnreceive?.quantity) === 7,
    status: fullUnreceive.status,
  });

  // Clear decoy lot so later smoke stock totals stay PO-driven.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-OTHER',
      quantity: -7,
      reason: 'smoke clear decoy lot after unreceive reverse check',
    },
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
    body: {
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
    },
  });
  results.push({
    step: 'rereceive-po-after-unreceive',
    ok: rereceived.status === 'RECEIVED' && Number(rereceived.lines?.[0]?.receivedQuantity) === 10,
    status: rereceived.status,
  });

  const poReceivedBeforePr = Number(rereceived.lines?.[0]?.receivedQuantity);
  const stockBeforePr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforePr = sumStockQty(stockBeforePr, item.id, warehouse.id);

  const poLineUnitPrice = Number(rereceived.lines?.[0]?.unitPrice);
  const purchaseReturn = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      purchaseOrderId: po.id,
      reason: 'smoke vendor return',
      lines: [
        {
          itemId: item.id,
          quantity: 3,
          unitPrice: 999,
          purchaseOrderLineId: rereceived.lines?.[0]?.id,
        },
      ],
    },
  });
  results.push({
    step: 'create-purchase-return',
    ok:
      purchaseReturn.status === 'DRAFT' &&
      purchaseReturn.purchaseOrderId === po.id &&
      Number(purchaseReturn.lines?.[0]?.unitPrice) === poLineUnitPrice,
    status: purchaseReturn.status,
    unitPrice: purchaseReturn.lines?.[0]?.unitPrice,
    sourceUnitPrice: poLineUnitPrice,
  });

  let linkedPrOverQtyBlocked = false;
  try {
    await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        purchaseOrderId: po.id,
        lines: [
          {
            itemId: item.id,
            quantity: poReceivedBeforePr - 3 + 1,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedPrOverQtyBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-purchase-return-cumulative-qty-blocked',
    ok: linkedPrOverQtyBlocked,
  });

  let linkedPrDupLinesBlocked = false;
  try {
    await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        purchaseOrderId: po.id,
        lines: [
          {
            itemId: item.id,
            quantity: 4,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
          {
            itemId: item.id,
            quantity: 4,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedPrDupLinesBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-purchase-return-duplicate-source-lines-blocked',
    ok: linkedPrDupLinesBlocked,
  });

  const submittedPr = await submitAndApprovePurchaseReturn(token, purchaseReturn.id);
  results.push({
    step: 'submit-purchase-return',
    ok: submittedPr.status === 'SUBMITTED',
    status: submittedPr.status,
  });

  const partialPr = await req(`/purchase-returns/${purchaseReturn.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: purchaseReturn.lines[0].id, quantity: 1 }],
    },
  });
  const stockAfterPartialPr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const movementsAfterPr = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const prMovement = movementsAfterPr.items.find(
    (row) =>
      row.referenceType === 'purchase_return' &&
      row.referenceId === purchaseReturn.id &&
      row.type === 'OUTBOUND',
  );
  const poAfterPartialPr = await req(`/purchase-orders/${po.id}`, { token });
  results.push({
    step: 'post-purchase-return-partial',
    ok:
      partialPr.status === 'PARTIALLY_RETURNED' &&
      Number(partialPr.lines?.[0]?.returnedQuantity) === 1 &&
      sumStockQty(stockAfterPartialPr, item.id, warehouse.id) === onHandBeforePr - 1 &&
      Boolean(prMovement) &&
      Number(poAfterPartialPr.lines?.[0]?.receivedQuantity) === poReceivedBeforePr &&
      poAfterPartialPr.status === 'RECEIVED',
    status: partialPr.status,
    quantity: sumStockQty(stockAfterPartialPr, item.id, warehouse.id),
    poReceived: poAfterPartialPr.lines?.[0]?.receivedQuantity,
  });

  let overReturnBlocked = false;
  try {
    await req(`/purchase-returns/${purchaseReturn.id}/return`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: purchaseReturn.lines[0].id, quantity: 99 }],
      },
    });
  } catch (error) {
    overReturnBlocked = error.status === 400;
  }
  results.push({
    step: 'post-purchase-return-over-blocked',
    ok: overReturnBlocked,
  });

  let cancelPostedPrBlocked = false;
  try {
    await req(`/purchase-returns/${purchaseReturn.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPostedPrBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-posted-purchase-return-blocked',
    ok: cancelPostedPrBlocked,
  });

  const completePr = await req(`/purchase-returns/${purchaseReturn.id}/return`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'post-purchase-return-complete',
    ok:
      completePr.status === 'RETURNED' &&
      Number(completePr.lines?.[0]?.returnedQuantity) === 3,
    status: completePr.status,
  });

  const standalonePr = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      reason: 'standalone',
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await submitAndApprovePurchaseReturn(token, standalonePr.id);
  const postedStandalonePr = await req(`/purchase-returns/${standalonePr.id}/return`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'standalone-purchase-return',
    ok: postedStandalonePr.status === 'RETURNED' && !postedStandalonePr.purchaseOrderId,
    status: postedStandalonePr.status,
  });

  let prInsufficientBlocked = false;
  try {
    const hugePr = await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        lines: [{ itemId: item.id, quantity: 99999, unitPrice: 1 }],
      },
    });
    await submitAndApprovePurchaseReturn(token, hugePr.id);
    await req(`/purchase-returns/${hugePr.id}/return`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    prInsufficientBlocked = error.status === 409;
  }
  results.push({
    step: 'purchase-return-insufficient-stock',
    ok: prInsufficientBlocked,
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

  const stockBeforeAdjust = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeAdjust = sumStockQty(stockBeforeAdjust, item.id, warehouse.id);

  // Credit limit must count uninvoiced CONFIRMED SO exposure (needs stock to reserve).
  await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: 40 },
  });
  const soCreditOpenA = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 2, unitPrice: 19.5 }],
    },
  });
  const confirmedCreditOpenA = await submitAndApproveSalesOrder(
    token,
    soCreditOpenA.id,
    warehouse.id,
  );
  results.push({
    step: 'confirm-so-under-credit-for-open-exposure',
    ok: confirmedCreditOpenA.status === 'CONFIRMED',
    status: confirmedCreditOpenA.status,
  });
  const soCreditOpenB = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 19.5 }],
    },
  });
  let openSoCreditBlocked = false;
  let openSoCreditMessage = '';
  try {
    await req(`/sales-orders/${soCreditOpenB.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', soCreditOpenB.id);
  } catch (error) {
    openSoCreditBlocked = error.status === 400;
    openSoCreditMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'confirm-so-credit-open-so-exposure-blocked',
    ok:
      openSoCreditBlocked &&
      /credit limit|信用额度/i.test(openSoCreditMessage) &&
      /open SO|未结销售单/i.test(openSoCreditMessage),
    message: openSoCreditMessage,
  });
  await req(`/sales-orders/${soCreditOpenA.id}/cancel`, { method: 'POST', token });
  await req(`/sales-orders/${soCreditOpenB.id}/cancel`, { method: 'POST', token });
  await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: null },
  });

  const adjustReason = 'smoke cycle count';
  const adjusted = await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
      quantity: 5,
      reason: adjustReason,
    },
  });
  const stockAfterAdjust = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qtyAfterAdjust = sumStockQty(stockAfterAdjust, item.id, warehouse.id);
  results.push({
    step: 'stock-adjust-plus',
    ok:
      Number(adjusted.quantity) ===
        Number(
          stockBeforeAdjust.find(
            (row) =>
              row.binId === mainDefaultBin.id && row.lotCode === 'LOT-SMOKE',
          )?.quantity ?? 0,
        ) +
          5 &&
      qtyAfterAdjust === onHandBeforeAdjust + 5,
    quantity: qtyAfterAdjust,
  });

  const levelsFiltered = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'stock-levels-filter-item-warehouse',
    ok:
      Array.isArray(levelsFiltered) &&
      levelsFiltered.length >= 1 &&
      levelsFiltered.every(
        (row) => row.itemId === item.id && row.warehouseId === warehouse.id,
      ) &&
      sumStockQty(levelsFiltered, item.id, warehouse.id) === onHandBeforeAdjust + 5,
    quantity: sumStockQty(levelsFiltered, item.id, warehouse.id),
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

  const stockBeforeStk = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeStk = sumStockQty(stockBeforeStk, item.id, warehouse.id);
  const lotSliceBeforeStk = findSlice(
    stockBeforeStk,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const lotSliceQtyBeforeStk = Number(lotSliceBeforeStk?.quantity ?? 0);
  const stocktakePlus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake plus',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: lotSliceQtyBeforeStk + 2,
        },
      ],
    },
  });
  results.push({
    step: 'create-stocktake',
    ok:
      stocktakePlus.status === 'DRAFT' &&
      Number(stocktakePlus.lines?.[0]?.systemQuantity) === lotSliceQtyBeforeStk &&
      Number(stocktakePlus.lines?.[0]?.variance) === 2,
    status: stocktakePlus.status,
  });
  const submittedStk = await req(`/stocktakes/${stocktakePlus.id}/submit`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'submit-stocktake',
    ok: submittedStk.status === 'COUNTED',
    status: submittedStk.status,
  });
  const postedStk = await req(`/stocktakes/${stocktakePlus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterStkPlus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const stkMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const stkMovement = stkMovements.items.find(
    (row) =>
      row.referenceType === 'stocktake' &&
      row.referenceId === stocktakePlus.id &&
      row.type === 'ADJUSTMENT',
  );
  results.push({
    step: 'post-stocktake-plus',
    ok:
      postedStk.status === 'POSTED' &&
      sumStockQty(stockAfterStkPlus, item.id, warehouse.id) === onHandBeforeStk + 2 &&
      Boolean(stkMovement) &&
      stkMovement?.reason === 'smoke stocktake plus',
    status: postedStk.status,
    quantity: sumStockQty(stockAfterStkPlus, item.id, warehouse.id),
  });

  let cancelPostedStkBlocked = false;
  try {
    await req(`/stocktakes/${stocktakePlus.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPostedStkBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-posted-stocktake-blocked',
    ok: cancelPostedStkBlocked,
  });

  const onHandBeforeZeroStk = sumStockQty(stockAfterStkPlus, item.id, warehouse.id);
  const lotSliceAfterPlus = findSlice(
    stockAfterStkPlus,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const movementsBeforeZero = stkMovements.meta?.total ?? stkMovements.items.length;
  const stocktakeZero = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake zero',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: Number(lotSliceAfterPlus?.quantity ?? onHandBeforeZeroStk),
        },
      ],
    },
  });
  await req(`/stocktakes/${stocktakeZero.id}/submit`, { method: 'POST', token });
  const postedZero = await req(`/stocktakes/${stocktakeZero.id}/post`, {
    method: 'POST',
    token,
  });
  const movementsAfterZero = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const zeroStkMovement = movementsAfterZero.items.find(
    (row) =>
      row.referenceType === 'stocktake' && row.referenceId === stocktakeZero.id,
  );
  results.push({
    step: 'post-stocktake-zero-variance',
    ok:
      postedZero.status === 'POSTED' &&
      !zeroStkMovement &&
      Number(movementsAfterZero.meta?.total ?? movementsAfterZero.items.length) ===
        Number(movementsBeforeZero),
    status: postedZero.status,
  });

  const levelsBeforeTransfer = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeTransfer = sumStockQty(levelsBeforeTransfer, item.id, warehouse.id);
  const secondaryLevelsBeforeTransfer = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
    { token },
  );
  const secondaryBeforeTransfer = sumStockQty(
    secondaryLevelsBeforeTransfer,
    item.id,
    secondary.id,
  );

  const trfDraftCancel = await req('/stock-transfer-orders', {
    method: 'POST',
    token,
    body: {
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      reason: 'smoke cancel draft',
      lines: [{ itemId: item.id, quantity: 1 }],
    },
  });
  const cancelledTrf = await req(`/stock-transfer-orders/${trfDraftCancel.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'stock-transfer-order-cancel-draft',
    ok:
      trfDraftCancel.status === 'DRAFT' &&
      String(trfDraftCancel.number).startsWith('TRF-') &&
      cancelledTrf.status === 'CANCELLED',
    status: cancelledTrf.status,
  });

  const trf = await req('/stock-transfer-orders', {
    method: 'POST',
    token,
    body: {
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      reason: 'smoke two-step transfer',
      lines: [{ itemId: item.id, quantity: 4 }],
    },
  });
  results.push({
    step: 'create-stock-transfer-order',
    ok: trf.status === 'DRAFT' && trf.lines?.length === 1,
    status: trf.status,
    number: trf.number,
  });

  let issueBeforeApproveBlocked = false;
  try {
    await req(`/stock-transfer-orders/${trf.id}/issue`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    issueBeforeApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'issue-transfer-before-approve-blocked',
    ok: issueBeforeApproveBlocked,
  });

  const issuedTrf = await submitAndApproveStockTransfer(token, trf.id);
  const afterIssueFrom = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const afterIssueTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const issueMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const issueOut = issueMovements.items.find(
    (row) =>
      row.referenceType === 'stock_transfer' &&
      row.referenceId === trf.id &&
      row.type === 'TRANSFER' &&
      row.warehouseId === warehouse.id &&
      Number(row.quantity) === 4,
  );
  const warehousesAfterIssue = await req('/warehouses', { token });
  const transitWh = (Array.isArray(warehousesAfterIssue) ? warehousesAfterIssue : []).find(
    (row) => row.isTransit === true || row.code === 'IN_TRANSIT',
  );
  const afterIssueTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : 0;
  results.push({
    step: 'issue-stock-transfer-order',
    ok:
      issuedTrf.status === 'ISSUED' &&
      Number(issuedTrf.lines?.[0]?.shippedQuantity) === 4 &&
      afterIssueFrom === onHandBeforeTransfer - 4 &&
      afterIssueTo === secondaryBeforeTransfer &&
      Boolean(issueOut) &&
      Boolean(transitWh?.id) &&
      afterIssueTransit === 4,
    status: issuedTrf.status,
    from: afterIssueFrom,
    transit: afterIssueTransit,
    transitWarehouseId: transitWh?.id,
  });

  let cancelIssuedTrfBlocked = false;
  try {
    await req(`/stock-transfer-orders/${trf.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelIssuedTrfBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-stock-transfer-blocked',
    ok: cancelIssuedTrfBlocked,
  });

  const partialTrf = await req(`/stock-transfer-orders/${trf.id}/receive`, {
    method: 'POST',
    token,
    body: {
      lines: [{ lineId: trf.lines[0].id, quantity: 1 }],
    },
  });
  const afterPartialTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  results.push({
    step: 'receive-stock-transfer-partial',
    ok:
      partialTrf.status === 'PARTIALLY_RECEIVED' &&
      Number(partialTrf.lines?.[0]?.receivedQuantity) === 1 &&
      afterPartialTo === secondaryBeforeTransfer + 1,
    status: partialTrf.status,
    to: afterPartialTo,
  });

  const fullTrf = await req(`/stock-transfer-orders/${trf.id}/receive`, {
    method: 'POST',
    token,
    body: {},
  });
  const afterFullTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const receiveMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}&pageSize=50`,
    { token },
  );
  const receiveIns = receiveMovements.items.filter(
    (row) =>
      row.referenceType === 'stock_transfer' &&
      row.referenceId === trf.id &&
      row.type === 'TRANSFER' &&
      Number(row.quantity) > 0,
  );
  const receiveInQty = receiveIns.reduce((sum, row) => sum + Number(row.quantity), 0);
  const afterFullTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : -1;
  results.push({
    step: 'receive-stock-transfer-full',
    ok:
      fullTrf.status === 'RECEIVED' &&
      Number(fullTrf.lines?.[0]?.receivedQuantity) === 4 &&
      afterFullTo === secondaryBeforeTransfer + 4 &&
      receiveInQty === 4 &&
      afterFullTransit === 0,
    status: fullTrf.status,
    to: afterFullTo,
    transit: afterFullTransit,
  });

  const onHandBeforeInstant = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const secondaryBeforeInstant = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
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
      Number(transferred.from?.quantity) === onHandBeforeInstant - 3 &&
      Number(transferred.to?.quantity) === secondaryBeforeInstant + 3,
    from: transferred.from?.quantity,
    to: transferred.to?.quantity,
  });

  const levelsForReorder = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}`,
    { token },
  );
  const availableForReorder = (Array.isArray(levelsForReorder) ? levelsForReorder : []).reduce(
    (sum, row) => sum + Number(row.availableQuantity ?? 0),
    0,
  );
  const openPoPage = await reqPaged('/purchase-orders?pageSize=100', { token });
  const openPoStatuses = new Set(['DRAFT', 'SUBMITTED', 'PARTIALLY_RECEIVED']);
  const openPoQtyForItem = (openPoPage.items ?? [])
    .filter((po) => openPoStatuses.has(po.status))
    .flatMap((po) => po.lines ?? [])
    .filter((line) => line.itemId === item.id)
    .reduce(
      (sum, line) =>
        sum + Number(line.quantity) - Number(line.receivedQuantity ?? 0),
      0,
    );
  const targetReorderPoint = availableForReorder + openPoQtyForItem + 5;
  const itemForReorder = await req(`/items/${item.id}`, {
    method: 'PUT',
    token,
    body: {
      safetyStock: 2,
      reorderPoint: targetReorderPoint,
    },
  });
  const reorderSuggestions = await req('/stock-reorder-suggestions', { token });
  const suggestion = (Array.isArray(reorderSuggestions) ? reorderSuggestions : []).find(
    (row) => row.itemId === item.id,
  );
  results.push({
    step: 'stock-reorder-suggestions',
    ok:
      Number(itemForReorder.reorderPoint) === targetReorderPoint &&
      Boolean(suggestion) &&
      Number(suggestion.suggestedQuantity) === 5 &&
      Number(suggestion.availableQuantity) === availableForReorder &&
      Number(suggestion.openPurchaseQuantity) === openPoQtyForItem &&
      Number(suggestion.projectedAvailableQuantity) ===
        availableForReorder + openPoQtyForItem &&
      suggestion.belowSafety === (availableForReorder + 1e-9 < 2),
    suggestedQuantity: suggestion?.suggestedQuantity,
    availableQuantity: suggestion?.availableQuantity,
    openPurchaseQuantity: suggestion?.openPurchaseQuantity,
    projectedAvailableQuantity: suggestion?.projectedAvailableQuantity,
  });

  const dashboardAfterReorder = await req('/dashboard/summary', { token });
  results.push({
    step: 'dashboard-summary-reorder-count',
    ok: Number(dashboardAfterReorder.inventory?.reorderSuggestionCount) >= 1,
    reorderSuggestionCount: dashboardAfterReorder.inventory?.reorderSuggestionCount,
  });

  const reorderPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        {
          itemId: item.id,
          quantity: Number(suggestion?.suggestedQuantity ?? 5),
          unitPrice: 1,
        },
      ],
    },
  });
  results.push({
    step: 'purchase-order-from-reorder-suggestion',
    ok:
      reorderPo.status === 'DRAFT' &&
      Array.isArray(reorderPo.lines) &&
      reorderPo.lines.some(
        (line) =>
          line.itemId === item.id && Number(line.quantity) === Number(suggestion?.suggestedQuantity ?? 5),
      ),
    number: reorderPo.number,
    status: reorderPo.status,
  });

  const suggestionsWithDraftPo = await req('/stock-reorder-suggestions', { token });
  const suggestionWithDraft = (Array.isArray(suggestionsWithDraftPo)
    ? suggestionsWithDraftPo
    : []
  ).find((row) => row.itemId === item.id);
  results.push({
    step: 'reorder-suggestions-count-draft-po',
    ok: suggestionWithDraft == null,
    openPurchaseQuantity: suggestionWithDraft?.openPurchaseQuantity,
    suggestedQuantity: suggestionWithDraft?.suggestedQuantity,
  });

  const submittedReorderPo = await submitAndApprovePurchaseOrder(token, reorderPo.id);
  const suggestionsWithOpenPo = await req('/stock-reorder-suggestions', { token });
  const suggestionWithOpenPo = (Array.isArray(suggestionsWithOpenPo)
    ? suggestionsWithOpenPo
    : []
  ).find((row) => row.itemId === item.id);
  results.push({
    step: 'reorder-suggestions-subtract-open-po',
    ok:
      submittedReorderPo.status === 'SUBMITTED' &&
      suggestionWithOpenPo == null,
    poStatus: submittedReorderPo.status,
    stillSuggested: Boolean(suggestionWithOpenPo),
    openPurchaseQuantity: suggestionWithOpenPo?.openPurchaseQuantity,
  });

  // Clear open PO so later shortage / stock flows are not polluted.
  await req(`/purchase-orders/${reorderPo.id}/cancel`, { method: 'POST', token });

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

  const stockBeforeConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeConfirm = sumStockQty(stockBeforeConfirm, item.id, warehouse.id);
  const reservedBeforeConfirm = sumStockReserved(
    stockBeforeConfirm,
    item.id,
    warehouse.id,
  );
  /** Baseline on-hand for later ship/unship asserts (may drop after stocktake minus). */
  let onHandForSoCycle = onHandBeforeConfirm;

  const confirmed = await submitAndApproveSalesOrder(token, so.id, warehouse.id);
  const stockAfterConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandAfterConfirm = sumStockQty(stockAfterConfirm, item.id, warehouse.id);
  const reservedAfterConfirm = sumStockReserved(stockAfterConfirm, item.id, warehouse.id);
  const availableAfterConfirm = sumStockAvailable(
    stockAfterConfirm,
    item.id,
    warehouse.id,
  );
  const openConfirmQty = confirmed.lines.reduce(
    (sum, line) => sum + Number(line.quantity) - Number(line.shippedQuantity),
    0,
  );
  results.push({
    step: 'confirm-so',
    ok:
      confirmed.status === 'CONFIRMED' &&
      confirmed.warehouseId === warehouse.id &&
      onHandAfterConfirm === onHandBeforeConfirm &&
      reservedAfterConfirm === reservedBeforeConfirm + openConfirmQty &&
      availableAfterConfirm ===
        onHandBeforeConfirm - (reservedBeforeConfirm + openConfirmQty),
    status: confirmed.status,
    reserved: reservedAfterConfirm,
    available: availableAfterConfirm,
  });

  let overReserveBlocked = false;
  try {
    const soOver = await req('/sales-orders', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 9999, unitPrice: 1 }],
      },
    });
    await req(`/sales-orders/${soOver.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', soOver.id);
  } catch (error) {
    overReserveBlocked = error.status === 409;
  }
  results.push({
    step: 'confirm-so-over-atp-blocked',
    ok: overReserveBlocked,
  });

  const lotSliceAfterConfirm = findSlice(
    stockAfterConfirm,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const lotSliceQtyAfterConfirm = Number(lotSliceAfterConfirm?.quantity ?? 0);
  const stocktakeMinus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake minus',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: lotSliceQtyAfterConfirm - 1,
        },
      ],
    },
  });
  await req(`/stocktakes/${stocktakeMinus.id}/submit`, { method: 'POST', token });
  const postedMinus = await req(`/stocktakes/${stocktakeMinus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterMinus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'post-stocktake-minus-ok',
    ok:
      postedMinus.status === 'POSTED' &&
      sumStockQty(stockAfterMinus, item.id, warehouse.id) === onHandAfterConfirm - 1 &&
      sumStockReserved(stockAfterMinus, item.id, warehouse.id) === reservedAfterConfirm &&
      onHandAfterConfirm - 1 >= reservedAfterConfirm,
    quantity: sumStockQty(stockAfterMinus, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterMinus, item.id, warehouse.id),
  });
  onHandForSoCycle = sumStockQty(stockAfterMinus, item.id, warehouse.id);

  let stocktakeBelowReservedBlocked = false;
  let belowReservedStkStatus = null;
  try {
    const belowReserved = await req('/stocktakes', {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        reason: 'smoke stocktake below reserved',
        lines: [
          {
            itemId: item.id,
            binId: mainDefaultBin.id,
            lotCode: 'LOT-SMOKE',
            countedQuantity: Math.max(0, reservedAfterConfirm - 1),
          },
        ],
      },
    });
    await req(`/stocktakes/${belowReserved.id}/submit`, { method: 'POST', token });
    await req(`/stocktakes/${belowReserved.id}/post`, { method: 'POST', token });
  } catch (error) {
    stocktakeBelowReservedBlocked = error.status === 409;
    try {
      const listed = await reqPaged('/stocktakes?page=1&pageSize=50', { token });
      const stuck = listed.items.find(
        (row) => row.reason === 'smoke stocktake below reserved',
      );
      belowReservedStkStatus = stuck?.status ?? null;
    } catch {
      belowReservedStkStatus = null;
    }
  }
  results.push({
    step: 'post-stocktake-below-reserved-blocked',
    ok: stocktakeBelowReservedBlocked && belowReservedStkStatus === 'COUNTED',
    status: belowReservedStkStatus,
  });

  const soCancel = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await submitAndApproveSalesOrder(token, soCancel.id, warehouse.id);
  const stockAfterCancelConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const reservedAfterCancelConfirm = sumStockReserved(
    stockAfterCancelConfirm,
    item.id,
    warehouse.id,
  );
  const cancelledReserveSo = await req(`/sales-orders/${soCancel.id}/cancel`, {
    method: 'POST',
    token,
  });
  const stockAfterCancelRelease = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'cancel-confirmed-so-releases-reservation',
    ok:
      cancelledReserveSo.status === 'CANCELLED' &&
      sumStockReserved(stockAfterCancelRelease, item.id, warehouse.id) ===
        reservedAfterCancelConfirm - 1,
    reserved: sumStockReserved(stockAfterCancelRelease, item.id, warehouse.id),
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
  const stockAfterShip = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'ship-so',
    ok: shipped.status === 'SHIPPED',
    status: shipped.status,
  });
  results.push({
    step: 'stock-after-ship',
    ok:
      sumStockQty(stockAfterShip, item.id, warehouse.id) ===
        onHandForSoCycle - openConfirmQty &&
      sumStockReserved(stockAfterShip, item.id, warehouse.id) === reservedBeforeConfirm,
    quantity: sumStockQty(stockAfterShip, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterShip, item.id, warehouse.id),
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
  const stockAfterPartialUnship = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unship-so-partial',
    ok:
      partialUnship.status === 'PARTIALLY_SHIPPED' &&
      Number(partialUnship.lines?.find((line) => line.id === soLineId)?.shippedQuantity) === 0 &&
      sumStockQty(stockAfterPartialUnship, item.id, warehouse.id) ===
        onHandForSoCycle - openConfirmQty + 2 &&
      sumStockReserved(stockAfterPartialUnship, item.id, warehouse.id) ===
        reservedBeforeConfirm + 2,
    status: partialUnship.status,
    quantity: sumStockQty(stockAfterPartialUnship, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterPartialUnship, item.id, warehouse.id),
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
  const stockAfterFullUnship = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unship-so-full',
    ok:
      fullUnship.status === 'CONFIRMED' &&
      fullUnship.lines?.every((line) => Number(line.shippedQuantity) === 0) &&
      sumStockQty(stockAfterFullUnship, item.id, warehouse.id) === onHandForSoCycle &&
      sumStockReserved(stockAfterFullUnship, item.id, warehouse.id) ===
        reservedBeforeConfirm + openConfirmQty,
    status: fullUnship.status,
    reserved: sumStockReserved(stockAfterFullUnship, item.id, warehouse.id),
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

  // Soft reserve is warehouse-FIFO; picking a non-FIFO bin must still ship
  // (release FIFO, outbound from the chosen slice). After main SO ship/unship
  // cycle so stocktake/onHandForSoCycle baselines stay intact.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: extraBin.id,
      lotCode: 'LOT-PICK',
      quantity: 2,
      reason: 'smoke pick-bin stock',
    },
  });
  const pickProbeSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-orders/${pickProbeSo.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  await approveDocument(token, 'SALES_ORDER', pickProbeSo.id);
  const pickShipped = await req(`/sales-orders/${pickProbeSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: pickProbeSo.lines[0].id,
          quantity: 1,
          binId: extraBin.id,
          lotCode: 'LOT-PICK',
        },
      ],
    },
  });
  results.push({
    step: 'ship-so-pick-bin-after-fifo-reserve',
    ok: pickShipped.status === 'SHIPPED',
    status: pickShipped.status,
  });
  // Remove leftover LOT-PICK unit so later return/shortage baselines stay stable.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: extraBin.id,
      lotCode: 'LOT-PICK',
      quantity: -1,
      reason: 'smoke pick-bin cleanup',
    },
  });

  // Multi-step SO approval: step2 amountMin + role; small one-step, large two-step + 403.
  // Over-ATP submit may leave PENDING SO approvals; clear before flow upsert.
  await clearPendingApprovals(token, 'SALES_ORDER');
  const flowRoleStamp = Date.now();
  const flowRoleCode = `smoke-so-approver-${flowRoleStamp}`;
  const flowRole = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: flowRoleCode,
      name: 'Smoke SO Approver',
      permissionIds: [],
    },
  });
  const soFlowConfigured = await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke SO multi-step',
      isActive: true,
      steps: [
        { stepOrder: 1, amountMin: null, approverRoleId: null },
        {
          stepOrder: 2,
          amountMin: 100,
          approverRoleId: flowRole.id,
        },
      ],
    },
  });
  results.push({
    step: 'configure-so-multi-step-flow',
    ok:
      soFlowConfigured?.isActive === true &&
      soFlowConfigured?.steps?.length === 2 &&
      Number(soFlowConfigured.steps[1]?.amountMin) === 100,
    steps: soFlowConfigured?.steps?.length,
  });

  const soSmallFlow = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 50 }],
    },
  });
  await req(`/sales-orders/${soSmallFlow.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const smallPending = await findPendingApproval(
    token,
    'SALES_ORDER',
    soSmallFlow.id,
  );
  results.push({
    step: 'so-small-amount-single-step-pending',
    ok:
      Number(smallPending.stepOrder) === 1 &&
      Number(smallPending.stepCount) === 1 &&
      Number(smallPending.documentAmount) === 50,
    stepOrder: smallPending.stepOrder,
    stepCount: smallPending.stepCount,
    documentAmount: smallPending.documentAmount,
  });
  await approveDocument(token, 'SALES_ORDER', soSmallFlow.id);
  const soSmallConfirmed = await req(`/sales-orders/${soSmallFlow.id}`, {
    token,
  });
  results.push({
    step: 'so-small-amount-one-approve-confirmed',
    ok: soSmallConfirmed.status === 'CONFIRMED',
    status: soSmallConfirmed.status,
  });
  await req(`/sales-orders/${soSmallFlow.id}/cancel`, { method: 'POST', token });

  const soLargeFlow = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 200 }],
    },
  });
  await req(`/sales-orders/${soLargeFlow.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const largeStep1 = await findPendingApproval(
    token,
    'SALES_ORDER',
    soLargeFlow.id,
  );
  results.push({
    step: 'so-large-amount-two-step-pending',
    ok:
      Number(largeStep1.stepOrder) === 1 &&
      Number(largeStep1.stepCount) === 2 &&
      Number(largeStep1.documentAmount) === 200 &&
      !largeStep1.approverRoleId,
    stepOrder: largeStep1.stepOrder,
    stepCount: largeStep1.stepCount,
    documentAmount: largeStep1.documentAmount,
  });
  await approveDocument(token, 'SALES_ORDER', soLargeFlow.id);
  const soAfterStep1 = await req(`/sales-orders/${soLargeFlow.id}`, { token });
  const largeStep2 = await findPendingApproval(
    token,
    'SALES_ORDER',
    soLargeFlow.id,
  );
  results.push({
    step: 'so-large-after-step1-still-pending',
    ok:
      soAfterStep1.status === 'PENDING_APPROVAL' &&
      Number(largeStep2.stepOrder) === 2 &&
      Number(largeStep2.stepCount) === 2 &&
      largeStep2.approverRoleId === flowRole.id,
    soStatus: soAfterStep1.status,
    stepOrder: largeStep2.stepOrder,
    approverRoleId: largeStep2.approverRoleId,
  });

  let step2WithoutRoleBlocked = false;
  try {
    await req(`/approval-requests/${largeStep2.id}/approve`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    step2WithoutRoleBlocked = error.status === 403;
  }
  results.push({
    step: 'so-large-step2-without-role-forbidden',
    ok: step2WithoutRoleBlocked,
  });

  const usersForFlow = await req('/users', { token });
  const adminForFlow = usersForFlow.find(
    (user) => user.email === 'admin@silky.local',
  );
  const rolesForFlow = await req('/roles', { token });
  const adminRoleForFlow = rolesForFlow.find((role) => role.code === 'admin');
  await req(`/users/${adminForFlow.id}/roles`, {
    method: 'PUT',
    token,
    body: { roleIds: [adminRoleForFlow.id, flowRole.id] },
  });
  const loginWithFlowRole = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenWithFlowRole = loginWithFlowRole.accessToken;
  await approveDocument(tokenWithFlowRole, 'SALES_ORDER', soLargeFlow.id);
  const soLargeConfirmed = await req(`/sales-orders/${soLargeFlow.id}`, {
    token: tokenWithFlowRole,
  });
  results.push({
    step: 'so-large-two-approves-confirmed',
    ok: soLargeConfirmed.status === 'CONFIRMED',
    status: soLargeConfirmed.status,
  });
  await req(`/sales-orders/${soLargeFlow.id}/cancel`, {
    method: 'POST',
    token: tokenWithFlowRole,
  });

  await req(`/users/${adminForFlow.id}/roles`, {
    method: 'PUT',
    token: tokenWithFlowRole,
    body: { roleIds: [adminRoleForFlow.id] },
  });
  await clearPendingApprovals(tokenWithFlowRole, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenWithFlowRole,
    body: {
      name: 'Smoke SO multi-step',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  await req(`/roles/${flowRole.id}`, {
    method: 'DELETE',
    token: tokenWithFlowRole,
  });
  results.push({
    step: 'reset-so-multi-step-flow',
    ok: true,
  });

  // ANY/ALL (或签/会签): two roles on one SO step.
  await clearPendingApprovals(token, 'SALES_ORDER');
  const decisionStamp = Date.now();
  const roleAnyA = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-any-a-${decisionStamp}`,
      name: 'Smoke ANY A',
      permissionIds: [],
    },
  });
  const roleAnyB = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-any-b-${decisionStamp}`,
      name: 'Smoke ANY B',
      permissionIds: [],
    },
  });
  const roleAllA = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-all-a-${decisionStamp}`,
      name: 'Smoke ALL A',
      permissionIds: [],
    },
  });
  const roleAllB = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-all-b-${decisionStamp}`,
      name: 'Smoke ALL B',
      permissionIds: [],
    },
  });

  let allNeedsTwoRolesBlocked = false;
  try {
    await req('/approval-flows/SALES_ORDER', {
      method: 'PUT',
      token,
      body: {
        name: 'Smoke SO ALL invalid',
        isActive: true,
        steps: [
          {
            stepOrder: 1,
            amountMin: null,
            approverRoleIds: [roleAllA.id],
            decisionMode: 'ALL',
          },
        ],
      },
    });
  } catch (error) {
    allNeedsTwoRolesBlocked = error.status === 400;
  }
  results.push({
    step: 'approval-all-needs-two-roles-blocked',
    ok: allNeedsTwoRolesBlocked,
  });

  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke SO ANY',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverRoleIds: [roleAnyA.id, roleAnyB.id],
          decisionMode: 'ANY',
        },
      ],
    },
  });
  const soAny = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 12 }],
    },
  });
  await req(`/sales-orders/${soAny.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const anyPending = await findPendingApproval(token, 'SALES_ORDER', soAny.id);
  results.push({
    step: 'so-any-pending-snapshot',
    ok:
      anyPending.decisionMode === 'ANY' &&
      (anyPending.requiredRoleIds?.length ?? 0) === 2 &&
      (anyPending.pendingRoleIds?.length ?? 0) === 2,
    decisionMode: anyPending.decisionMode,
    requiredRoleIds: anyPending.requiredRoleIds,
    pendingRoleIds: anyPending.pendingRoleIds,
  });
  const usersForDecision = await req('/users', { token });
  const adminForDecision = usersForDecision.find(
    (user) => user.email === 'admin@silky.local',
  );
  const rolesForDecision = await req('/roles', { token });
  const adminRoleForDecision = rolesForDecision.find(
    (role) => role.code === 'admin',
  );
  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token,
    body: { roleIds: [adminRoleForDecision.id, roleAnyA.id] },
  });
  const loginAny = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenAny = loginAny.accessToken;
  await approveDocument(tokenAny, 'SALES_ORDER', soAny.id);
  const soAnyConfirmed = await req(`/sales-orders/${soAny.id}`, {
    token: tokenAny,
  });
  results.push({
    step: 'so-any-one-role-confirms',
    ok: soAnyConfirmed.status === 'CONFIRMED',
    status: soAnyConfirmed.status,
  });
  await req(`/sales-orders/${soAny.id}/cancel`, {
    method: 'POST',
    token: tokenAny,
  });

  await clearPendingApprovals(tokenAny, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAny,
    body: {
      name: 'Smoke SO ALL',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverRoleIds: [roleAllA.id, roleAllB.id],
          decisionMode: 'ALL',
        },
      ],
    },
  });
  const soAll = await req('/sales-orders', {
    method: 'POST',
    token: tokenAny,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 13 }],
    },
  });
  await req(`/sales-orders/${soAll.id}/submit`, {
    method: 'POST',
    token: tokenAny,
    body: { warehouseId: warehouse.id },
  });
  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token: tokenAny,
    body: { roleIds: [adminRoleForDecision.id, roleAllA.id] },
  });
  const loginAllA = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenAllA = loginAllA.accessToken;
  const afterAllFirst = await approveDocument(
    tokenAllA,
    'SALES_ORDER',
    soAll.id,
  );
  const soAfterAllFirst = await req(`/sales-orders/${soAll.id}`, {
    token: tokenAllA,
  });
  results.push({
    step: 'so-all-first-vote-still-pending',
    ok:
      afterAllFirst.status === 'PENDING' &&
      soAfterAllFirst.status === 'PENDING_APPROVAL' &&
      afterAllFirst.decisionMode === 'ALL' &&
      (afterAllFirst.decisions?.length ?? 0) === 1 &&
      (afterAllFirst.pendingRoleIds ?? []).includes(roleAllB.id) &&
      !(afterAllFirst.pendingRoleIds ?? []).includes(roleAllA.id),
    status: afterAllFirst.status,
    soStatus: soAfterAllFirst.status,
    decisions: afterAllFirst.decisions?.length,
    pendingRoleIds: afterAllFirst.pendingRoleIds,
  });

  const allBStamp = Date.now();
  const allBUser = await req('/users', {
    method: 'POST',
    token: tokenAllA,
    body: {
      email: `smoke-all-b-${allBStamp}@silky.local`,
      displayName: 'Smoke ALL B',
      password: 'smokeAllB1',
      roleIds: [roleAllB.id, adminRoleForDecision.id],
    },
  });
  const loginAllB = await req('/auth/login', {
    method: 'POST',
    body: {
      email: allBUser.email,
      password: 'smokeAllB1',
      tenantSlug: 'demo',
    },
  });
  const tokenAllB = loginAllB.accessToken;
  await approveDocument(tokenAllB, 'SALES_ORDER', soAll.id);
  const soAllConfirmed = await req(`/sales-orders/${soAll.id}`, {
    token: tokenAllA,
  });
  results.push({
    step: 'so-all-second-vote-confirms',
    ok: soAllConfirmed.status === 'CONFIRMED',
    status: soAllConfirmed.status,
  });
  await req(`/sales-orders/${soAll.id}/cancel`, {
    method: 'POST',
    token: tokenAllA,
  });

  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token: tokenAllA,
    body: { roleIds: [adminRoleForDecision.id] },
  });
  await clearPendingApprovals(tokenAllA, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAllA,
    body: {
      name: 'Smoke SO default',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  await req(`/users/${allBUser.id}/roles`, {
    method: 'PUT',
    token: tokenAllA,
    body: { roleIds: [adminRoleForDecision.id] },
  });
  for (const role of [roleAnyA, roleAnyB, roleAllA, roleAllB]) {
    await req(`/roles/${role.id}`, { method: 'DELETE', token: tokenAllA });
  }
  results.push({
    step: 'reset-so-any-all-flow',
    ok: true,
  });

  // User matrix ANY/ALL: two explicit users on one SO step.
  await clearPendingApprovals(tokenAllB, 'SALES_ORDER');
  const userMatrixStamp = Date.now();
  const rolesForUserMatrix = await req('/roles', { token: tokenAllB });
  const adminRoleForUserMatrix = rolesForUserMatrix.find(
    (role) => role.code === 'admin',
  );
  const matrixUserA = await req('/users', {
    method: 'POST',
    token: tokenAllB,
    body: {
      email: `smoke-matrix-a-${userMatrixStamp}@silky.local`,
      displayName: 'Smoke Matrix A',
      password: 'smokeMatrixA1',
      roleIds: adminRoleForUserMatrix?.id ? [adminRoleForUserMatrix.id] : [],
    },
  });
  const matrixUserB = await req('/users', {
    method: 'POST',
    token: tokenAllB,
    body: {
      email: `smoke-matrix-b-${userMatrixStamp}@silky.local`,
      displayName: 'Smoke Matrix B',
      password: 'smokeMatrixB1',
      roleIds: adminRoleForUserMatrix?.id ? [adminRoleForUserMatrix.id] : [],
    },
  });

  let allNeedsTwoUsersBlocked = false;
  try {
    await req('/approval-flows/SALES_ORDER', {
      method: 'PUT',
      token: tokenAllB,
      body: {
        name: 'Smoke SO user ALL invalid',
        isActive: true,
        steps: [
          {
            stepOrder: 1,
            amountMin: null,
            approverUserIds: [matrixUserA.id],
            decisionMode: 'ALL',
          },
        ],
      },
    });
  } catch (error) {
    allNeedsTwoUsersBlocked = error.status === 400;
  }
  results.push({
    step: 'approval-all-needs-two-users-blocked',
    ok: allNeedsTwoUsersBlocked,
  });

  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAllB,
    body: {
      name: 'Smoke SO user ANY',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverUserIds: [matrixUserA.id, matrixUserB.id],
          decisionMode: 'ANY',
        },
      ],
    },
  });
  const soUserAny = await req('/sales-orders', {
    method: 'POST',
    token: tokenAllB,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 14 }],
    },
  });
  await req(`/sales-orders/${soUserAny.id}/submit`, {
    method: 'POST',
    token: tokenAllB,
    body: { warehouseId: warehouse.id },
  });
  const userAnyPending = await findPendingApproval(
    tokenAllB,
    'SALES_ORDER',
    soUserAny.id,
  );
  results.push({
    step: 'so-user-any-pending-snapshot',
    ok:
      userAnyPending.decisionMode === 'ANY' &&
      (userAnyPending.requiredUserIds?.length ?? 0) === 2 &&
      (userAnyPending.pendingUserIds?.length ?? 0) === 2 &&
      (userAnyPending.requiredRoleIds?.length ?? 0) === 0,
    decisionMode: userAnyPending.decisionMode,
    requiredUserIds: userAnyPending.requiredUserIds,
    pendingUserIds: userAnyPending.pendingUserIds,
  });

  let nonMatrixUserBlocked = false;
  try {
    await approveDocument(tokenAllB, 'SALES_ORDER', soUserAny.id);
  } catch (error) {
    nonMatrixUserBlocked = error.status === 403;
  }
  results.push({
    step: 'so-user-any-non-matrix-forbidden',
    ok: nonMatrixUserBlocked,
  });

  const loginMatrixA = await req('/auth/login', {
    method: 'POST',
    body: {
      email: matrixUserA.email,
      password: 'smokeMatrixA1',
      tenantSlug: 'demo',
    },
  });
  const tokenMatrixA = loginMatrixA.accessToken;
  await approveDocument(tokenMatrixA, 'SALES_ORDER', soUserAny.id);
  const soUserAnyConfirmed = await req(`/sales-orders/${soUserAny.id}`, {
    token: tokenMatrixA,
  });
  results.push({
    step: 'so-user-any-one-user-confirms',
    ok: soUserAnyConfirmed.status === 'CONFIRMED',
    status: soUserAnyConfirmed.status,
  });
  await req(`/sales-orders/${soUserAny.id}/cancel`, {
    method: 'POST',
    token: tokenMatrixA,
  });

  await clearPendingApprovals(tokenMatrixA, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenMatrixA,
    body: {
      name: 'Smoke SO user ALL',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverUserIds: [matrixUserA.id, matrixUserB.id],
          decisionMode: 'ALL',
        },
      ],
    },
  });
  const soUserAll = await req('/sales-orders', {
    method: 'POST',
    token: tokenMatrixA,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 15 }],
    },
  });
  await req(`/sales-orders/${soUserAll.id}/submit`, {
    method: 'POST',
    token: tokenMatrixA,
    body: { warehouseId: warehouse.id },
  });
  const afterUserAllFirst = await approveDocument(
    tokenMatrixA,
    'SALES_ORDER',
    soUserAll.id,
  );
  const soAfterUserAllFirst = await req(`/sales-orders/${soUserAll.id}`, {
    token: tokenMatrixA,
  });
  results.push({
    step: 'so-user-all-first-vote-still-pending',
    ok:
      afterUserAllFirst.status === 'PENDING' &&
      soAfterUserAllFirst.status === 'PENDING_APPROVAL' &&
      afterUserAllFirst.decisionMode === 'ALL' &&
      (afterUserAllFirst.decisions?.length ?? 0) === 1 &&
      (afterUserAllFirst.pendingUserIds ?? []).includes(matrixUserB.id) &&
      !(afterUserAllFirst.pendingUserIds ?? []).includes(matrixUserA.id),
    status: afterUserAllFirst.status,
    soStatus: soAfterUserAllFirst.status,
    decisions: afterUserAllFirst.decisions?.length,
    pendingUserIds: afterUserAllFirst.pendingUserIds,
  });

  const loginMatrixB = await req('/auth/login', {
    method: 'POST',
    body: {
      email: matrixUserB.email,
      password: 'smokeMatrixB1',
      tenantSlug: 'demo',
    },
  });
  const tokenMatrixB = loginMatrixB.accessToken;
  await approveDocument(tokenMatrixB, 'SALES_ORDER', soUserAll.id);
  const soUserAllConfirmed = await req(`/sales-orders/${soUserAll.id}`, {
    token: tokenMatrixB,
  });
  results.push({
    step: 'so-user-all-second-vote-confirms',
    ok: soUserAllConfirmed.status === 'CONFIRMED',
    status: soUserAllConfirmed.status,
  });
  await req(`/sales-orders/${soUserAll.id}/cancel`, {
    method: 'POST',
    token: tokenMatrixB,
  });

  await clearPendingApprovals(tokenMatrixB, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenMatrixB,
    body: {
      name: 'Smoke SO default',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  for (const user of [matrixUserA, matrixUserB]) {
    await req(`/users/${user.id}`, {
      method: 'PUT',
      token: tokenMatrixB,
      body: { isActive: false },
    });
  }
  results.push({
    step: 'reset-so-user-matrix-flow',
    ok: true,
  });

  const soShippedBeforeSr = reshipped.lines.map((line) => ({
    id: line.id,
    shippedQuantity: Number(line.shippedQuantity),
  }));
  const stockBeforeSr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeSr = sumStockQty(stockBeforeSr, item.id, warehouse.id);

  const soLineUnitPrice = Number(reshipped.lines?.[0]?.unitPrice);
  const soShippedQty = Number(reshipped.lines?.[0]?.shippedQuantity);
  let negativeReturnUnitPriceBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 1, unitPrice: -1 }],
      },
    });
  } catch (error) {
    negativeReturnUnitPriceBlocked = error.status === 400;
  }
  results.push({
    step: 'sales-return-negative-unit-price-blocked',
    ok: negativeReturnUnitPriceBlocked,
  });
  const salesReturnInvoiceDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: so.id, notes: 'smoke SR invoice' },
  });
  await submitAndApproveSalesInvoice(token, salesReturnInvoiceDraft.id);

  const salesReturn = await req('/sales-returns', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      salesOrderId: so.id,
      reason: 'smoke customer return',
      lines: [
        {
          itemId: item.id,
          quantity: 2,
          unitPrice: 18,
          salesOrderLineId: reshipped.lines?.[0]?.id,
        },
      ],
    },
  });
  results.push({
    step: 'create-sales-return',
    ok:
      salesReturn.status === 'DRAFT' &&
      salesReturn.salesOrderId === so.id &&
      Number(salesReturn.lines?.[0]?.unitPrice) === soLineUnitPrice,
    status: salesReturn.status,
    unitPrice: salesReturn.lines?.[0]?.unitPrice,
    sourceUnitPrice: soLineUnitPrice,
  });

  let linkedSrOverQtyBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        salesOrderId: so.id,
        lines: [
          {
            itemId: item.id,
            quantity: soShippedQty - 2 + 1,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedSrOverQtyBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-sales-return-cumulative-qty-blocked',
    ok: linkedSrOverQtyBlocked,
  });

  let linkedSrDupLinesBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        salesOrderId: so.id,
        lines: [
          {
            itemId: item.id,
            quantity: 2,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
          {
            itemId: item.id,
            quantity: 2,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedSrDupLinesBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-sales-return-duplicate-source-lines-blocked',
    ok: linkedSrDupLinesBlocked,
  });

  const confirmedSr = await submitAndApproveSalesReturn(
    token,
    salesReturn.id,
    warehouse.id,
  );
  results.push({
    step: 'confirm-sales-return',
    ok: confirmedSr.status === 'CONFIRMED' && confirmedSr.warehouseId === warehouse.id,
    status: confirmedSr.status,
  });

  const receivedSr = await req(`/sales-returns/${salesReturn.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterSr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const movementsAfterSr = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const srMovement = movementsAfterSr.items.find(
    (row) =>
      row.referenceType === 'sales_return' &&
      row.referenceId === salesReturn.id &&
      row.type === 'INBOUND',
  );
  const soAfterSr = await req(`/sales-orders/${so.id}`, { token });
  results.push({
    step: 'receive-sales-return',
    ok:
      receivedSr.status === 'RECEIVED' &&
      Number(receivedSr.lines?.[0]?.receivedQuantity) === 2 &&
      sumStockQty(stockAfterSr, item.id, warehouse.id) === onHandBeforeSr + 2 &&
      Boolean(srMovement) &&
      soAfterSr.lines?.every((line) => {
        const before = soShippedBeforeSr.find((row) => row.id === line.id);
        return before && Number(line.shippedQuantity) === before.shippedQuantity;
      }),
    status: receivedSr.status,
    quantity: sumStockQty(stockAfterSr, item.id, warehouse.id),
  });

  let cancelReceivedSrBlocked = false;
  try {
    await req(`/sales-returns/${salesReturn.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelReceivedSrBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-received-sales-return-blocked',
    ok: cancelReceivedSrBlocked,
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
  await submitAndApprovePurchaseOrder(token, multiPo.id);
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
  const confirmedMultiSo = await submitAndApproveSalesOrder(
    token,
    multiSo.id,
    warehouse.id,
  );
  const soLineA = confirmedMultiSo.lines[0];
  const soLineB = confirmedMultiSo.lines[1];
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

  const expectedSalesInvoiceTotal = completeSo.lines.reduce(
    (sum, line) => sum + Number(line.shippedQuantity) * Number(line.unitPrice),
    0,
  );

  const smokeTaxRate = await req('/tax-rates', {
    method: 'POST',
    token,
    body: {
      code: `VAT13-${Date.now().toString(36)}`,
      name: 'Smoke VAT 13%',
      rate: 0.13,
      isDefault: true,
      isActive: true,
    },
  });
  results.push({
    step: 'create-default-tax-rate',
    ok:
      Number(smokeTaxRate.rate) === 0.13 &&
      smokeTaxRate.isDefault === true &&
      smokeTaxRate.isActive === true,
    code: smokeTaxRate.code,
  });

  const expectedSalesTax = splitInclusiveTax(expectedSalesInvoiceTotal, 0.13);

  const salesInvoiceDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: {
      salesOrderId: completeSo.id,
      notes: 'smoke AR',
      taxRateId: smokeTaxRate.id,
    },
  });
  results.push({
    step: 'create-sales-invoice-draft',
    ok:
      salesInvoiceDraft.status === 'DRAFT' &&
      salesInvoiceDraft.salesOrderId === completeSo.id &&
      Number(salesInvoiceDraft.totalAmount) === expectedSalesInvoiceTotal &&
      salesInvoiceDraft.taxRateId === smokeTaxRate.id,
    status: salesInvoiceDraft.status,
    totalAmount: salesInvoiceDraft.totalAmount,
  });

  const salesInvoiceDeleted = await req(`/sales-invoices/${salesInvoiceDraft.id}`, {
    method: 'DELETE',
    token,
  });
  results.push({
    step: 'delete-sales-invoice-draft',
    ok: salesInvoiceDeleted?.ok === true,
  });

  const salesInvoice = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: completeSo.id, taxRateId: smokeTaxRate.id },
  });
  results.push({
    step: 'sales-invoice-default-currency',
    ok:
      salesInvoice.currency === 'CNY' &&
      Math.abs(Number(salesInvoice.exchangeRate) - 1) < 1e-8,
    currency: salesInvoice.currency,
    exchangeRate: salesInvoice.exchangeRate,
  });
  const issuedSalesInvoice = await submitAndApproveSalesInvoice(
    token,
    salesInvoice.id,
  );
  results.push({
    step: 'issue-sales-invoice',
    ok:
      issuedSalesInvoice.status === 'ISSUED' &&
      Number(issuedSalesInvoice.totalAmount) === expectedSalesInvoiceTotal &&
      Number(issuedSalesInvoice.taxAmount) === expectedSalesTax.taxAmount &&
      Number(issuedSalesInvoice.netAmount) === expectedSalesTax.netAmount &&
      Boolean(issuedSalesInvoice.issuedAt),
    status: issuedSalesInvoice.status,
    taxAmount: issuedSalesInvoice.taxAmount,
    netAmount: issuedSalesInvoice.netAmount,
  });

  const glJournalsAfterIssue = await reqPaged(
    `/gl/journals?sourceType=sales_invoice&sourceId=${encodeURIComponent(salesInvoice.id)}`,
    { token },
  );
  const salesInvoiceJournal = glJournalsAfterIssue.items.find(
    (row) => row.sourceType === 'sales_invoice' && row.sourceId === salesInvoice.id,
  );
  const journalDebit = (salesInvoiceJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const journalCredit = (salesInvoiceJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  results.push({
    step: 'gl-journal-after-sales-invoice-issue',
    ok:
      Boolean(salesInvoiceJournal) &&
      salesInvoiceJournal.status === 'POSTED' &&
      Math.abs(journalDebit - journalCredit) < 0.0001 &&
      Math.abs(journalDebit - expectedSalesInvoiceTotal) < 0.0001 &&
      (salesInvoiceJournal.lines?.length ?? 0) >= 2,
    number: salesInvoiceJournal?.number,
    debit: journalDebit,
    credit: journalCredit,
    lines: salesInvoiceJournal?.lines?.length,
  });

  const glBalancesAfterIssue = await req('/gl/account-balances', { token });
  const balByCode = new Map(
    (Array.isArray(glBalancesAfterIssue) ? glBalancesAfterIssue : []).map((row) => [
      row.code,
      row,
    ]),
  );
  results.push({
    step: 'gl-balances-after-sales-invoice-issue',
    ok:
      Number(balByCode.get('1122')?.debitTotal ?? 0) >= expectedSalesInvoiceTotal &&
      Number(balByCode.get('6001')?.creditTotal ?? 0) >= expectedSalesTax.netAmount &&
      Number(balByCode.get('2221')?.creditTotal ?? 0) >= expectedSalesTax.taxAmount,
    arDebit: balByCode.get('1122')?.debitTotal,
    revenueCredit: balByCode.get('6001')?.creditTotal,
    outputTaxCredit: balByCode.get('2221')?.creditTotal,
  });

  let cancelIssuedWithJournalBlocked = false;
  try {
    await req(`/sales-invoices/${salesInvoice.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelIssuedWithJournalBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-sales-invoice-with-journal-blocked',
    ok: cancelIssuedWithJournalBlocked,
  });

  const glAccounts = await req('/gl/accounts', { token });
  const cashAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '1001',
  );
  const arAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '1122',
  );
  const journalEntryDate = new Date().toISOString().slice(0, 10);
  const periodYear = Number(journalEntryDate.slice(0, 4));
  const periodMonth = Number(journalEntryDate.slice(5, 7));
  const manualJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke manual journal',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 1 },
        { accountId: arAccount.id, credit: 1 },
      ],
    },
  });
  results.push({
    step: 'create-manual-gl-journal-draft',
    ok:
      manualJournalDraft.status === 'DRAFT' &&
      !manualJournalDraft.sourceType &&
      manualJournalDraft.entryDate === journalEntryDate,
    status: manualJournalDraft.status,
    entryDate: manualJournalDraft.entryDate,
  });
  const manualJournalPosted = await submitAndApproveGlJournal(
    token,
    manualJournalDraft.id,
  );
  results.push({
    step: 'post-manual-gl-journal',
    ok: manualJournalPosted.status === 'POSTED' && Boolean(manualJournalPosted.postedAt),
    status: manualJournalPosted.status,
  });

  const periods = await req('/accounting-periods/ensure-year', {
    method: 'POST',
    token,
    body: { year: periodYear },
  });
  const currentPeriod = (Array.isArray(periods) ? periods : []).find(
    (row) => row.year === periodYear && row.month === periodMonth,
  );
  results.push({
    step: 'accounting-periods-ensure-year',
    ok:
      Array.isArray(periods) &&
      periods.length === 12 &&
      Boolean(currentPeriod?.id) &&
      currentPeriod.status === 'OPEN',
    year: periodYear,
    month: periodMonth,
    status: currentPeriod?.status,
  });

  const closedPeriod = await req(`/accounting-periods/${currentPeriod.id}/close`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accounting-period-close',
    ok: closedPeriod.status === 'CLOSED' && Boolean(closedPeriod.closedAt),
    status: closedPeriod?.status,
  });

  const blockedPeriodDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke closed-period journal',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 2 },
        { accountId: arAccount.id, credit: 2 },
      ],
    },
  });
  let postInClosedPeriodBlocked = false;
  try {
    await req(`/gl/journals/${blockedPeriodDraft.id}/submit`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    postInClosedPeriodBlocked = error.status === 400;
  }
  results.push({
    step: 'post-journal-in-closed-period-blocked',
    ok: postInClosedPeriodBlocked,
  });

  const reopenedPeriod = await req(`/accounting-periods/${currentPeriod.id}/reopen`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accounting-period-reopen',
    ok: reopenedPeriod.status === 'OPEN' && reopenedPeriod.closedAt == null,
    status: reopenedPeriod?.status,
  });

  const postedAfterReopen = await submitAndApproveGlJournal(
    token,
    blockedPeriodDraft.id,
  );
  results.push({
    step: 'post-journal-after-period-reopen',
    ok: postedAfterReopen.status === 'POSTED',
    status: postedAfterReopen?.status,
  });

  const bankAccount = await req('/bank-accounts', {
    method: 'POST',
    token,
    body: {
      code: `BANK-${Date.now().toString(36)}`,
      name: 'Smoke Bank',
      glAccountId: cashAccount.id,
      isActive: true,
    },
  });
  results.push({
    step: 'create-bank-account',
    ok: bankAccount.glAccountId === cashAccount.id && bankAccount.isActive === true,
    id: bankAccount?.id,
  });

  const cashDebitLine = (manualJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 1,
  );
  const bankStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 1,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: 1,
          memo: 'smoke bank inflow',
        },
      ],
    },
  });
  results.push({
    step: 'create-bank-statement',
    ok:
      bankStatement.status === 'DRAFT' &&
      Number(bankStatement.openingBalance) === 0 &&
      Number(bankStatement.closingBalance) === 1 &&
      bankStatement.lines?.length === 1,
    status: bankStatement?.status,
  });

  const reconCandidates = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const candidateHit = (Array.isArray(reconCandidates) ? reconCandidates : []).find(
    (row) => row.journalLineId === cashDebitLine?.id,
  );
  results.push({
    step: 'bank-recon-candidates',
    ok:
      Boolean(candidateHit) &&
      Number(candidateHit.signedAmount) === 1 &&
      Number(candidateHit.openAmount) === 1 &&
      Number(candidateHit.matchedAmount ?? 0) === 0,
    journalLineId: candidateHit?.journalLineId,
    openAmount: candidateHit?.openAmount,
  });

  const matchedStatement = await req(`/bank-statements/${bankStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: bankStatement.lines[0].id,
      journalLineId: cashDebitLine.id,
    },
  });
  results.push({
    step: 'bank-statement-match',
    ok: matchedStatement.lines?.[0]?.matchedJournalLineId === cashDebitLine.id,
    matchedJournalLineId: matchedStatement.lines?.[0]?.matchedJournalLineId,
  });

  const completedStatement = await req(`/bank-statements/${bankStatement.id}/complete`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-complete',
    ok:
      completedStatement.status === 'RECONCILED' &&
      Boolean(completedStatement.reconciledAt),
    status: completedStatement?.status,
  });

  const reopenedStatement = await req(
    `/bank-statements/${bankStatement.id}/reopen`,
    { method: 'POST', token },
  );
  results.push({
    step: 'bank-statement-reopen',
    ok:
      reopenedStatement.status === 'DRAFT' &&
      reopenedStatement.reconciledAt == null,
    status: reopenedStatement?.status,
    reconciledAt: reopenedStatement?.reconciledAt,
  });

  let reopenDraftBlocked = false;
  try {
    await req(`/bank-statements/${bankStatement.id}/reopen`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    reopenDraftBlocked = error.status === 400;
  }
  results.push({
    step: 'bank-statement-reopen-draft-blocked',
    ok: reopenDraftBlocked,
  });

  const unmatchedAfterReopen = await req(
    `/bank-statements/${bankStatement.id}/unmatch`,
    {
      method: 'POST',
      token,
      body: { lineId: reopenedStatement.lines[0].id },
    },
  );
  results.push({
    step: 'bank-statement-unmatch-after-reopen',
    ok:
      unmatchedAfterReopen.status === 'DRAFT' &&
      unmatchedAfterReopen.lines?.[0]?.matchedJournalLineId == null,
    matchedJournalLineId: unmatchedAfterReopen.lines?.[0]?.matchedJournalLineId,
  });

  const rematchedAfterReopen = await req(
    `/bank-statements/${bankStatement.id}/match`,
    {
      method: 'POST',
      token,
      body: {
        lineId: unmatchedAfterReopen.lines[0].id,
        journalLineId: cashDebitLine.id,
      },
    },
  );
  const recompletedStatement = await req(
    `/bank-statements/${bankStatement.id}/complete`,
    { method: 'POST', token },
  );
  results.push({
    step: 'bank-statement-recomplete-after-reopen',
    ok:
      rematchedAfterReopen.lines?.[0]?.matchedJournalLineId ===
        cashDebitLine.id &&
      recompletedStatement.status === 'RECONCILED' &&
      Boolean(recompletedStatement.reconciledAt),
    status: recompletedStatement?.status,
  });

  const cashDebit2Line = (postedAfterReopen.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 2,
  );
  const importStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 5,
      lines: [],
    },
  });
  const importedStatement = await req(`/bank-statements/${importStatement.id}/import`, {
    method: 'POST',
    token,
    body: {
      csv: `txnDate,amount,memo\n${journalEntryDate},5,smoke csv import\n`,
    },
  });
  results.push({
    step: 'bank-statement-csv-import',
    ok:
      importedStatement.status === 'DRAFT' &&
      importedStatement.lines?.length === 1 &&
      Number(importedStatement.lines[0]?.amount) === 5 &&
      importedStatement.lines[0]?.memo === 'smoke csv import',
    lines: importedStatement.lines?.length,
    amount: importedStatement.lines?.[0]?.amount,
  });

  const multiFormatStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 7,
      lines: [],
    },
  });
  const multiFormatImported = await req(
    `/bank-statements/${multiFormatStatement.id}/import`,
    {
      method: 'POST',
      token,
      body: {
        format: 'debit_credit',
        csv: `交易日期,借方金额,贷方金额,摘要\n${journalEntryDate},,7,smoke debit credit\n`,
      },
    },
  );
  results.push({
    step: 'bank-statement-multi-format-import',
    ok:
      multiFormatImported.status === 'DRAFT' &&
      multiFormatImported.lines?.length === 1 &&
      Number(multiFormatImported.lines[0]?.amount) === 7 &&
      multiFormatImported.lines[0]?.memo === 'smoke debit credit',
    lines: multiFormatImported.lines?.length,
    amount: multiFormatImported.lines?.[0]?.amount,
  });

  const partialMatched = await req(`/bank-statements/${importStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: importedStatement.lines[0].id,
      journalLineId: cashDebit2Line.id,
      amount: 2,
    },
  });
  const partialMatchedLine = (partialMatched.lines ?? []).find(
    (line) => line.matchedJournalLineId === cashDebit2Line.id,
  );
  const partialRemainderLine = (partialMatched.lines ?? []).find(
    (line) => !line.matchedJournalLineId,
  );
  results.push({
    step: 'bank-statement-partial-match-split',
    ok:
      partialMatched.lines?.length === 2 &&
      Number(partialMatchedLine?.amount) === 2 &&
      Number(partialRemainderLine?.amount) === 3 &&
      partialRemainderLine?.matchedJournalLineId == null,
    matchedAmount: partialMatchedLine?.amount,
    remainderAmount: partialRemainderLine?.amount,
    lines: partialMatched.lines?.length,
  });

  const remainderJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke bank remainder',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 3 },
        { accountId: arAccount.id, credit: 3 },
      ],
    },
  });
  const remainderJournalPosted = await submitAndApproveGlJournal(
    token,
    remainderJournalDraft.id,
  );
  const cashDebit3Line = (remainderJournalPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 3,
  );
  const remainderMatched = await req(`/bank-statements/${importStatement.id}/match`, {
    method: 'POST',
    token,
    body: {
      lineId: partialRemainderLine.id,
      journalLineId: cashDebit3Line.id,
    },
  });
  const importCompleted = await req(`/bank-statements/${importStatement.id}/complete`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'bank-statement-import-partial-complete',
    ok:
      remainderMatched.lines?.every((line) => Boolean(line.matchedJournalLineId)) &&
      importCompleted.status === 'RECONCILED' &&
      Boolean(importCompleted.reconciledAt),
    status: importCompleted?.status,
  });

  const journalPartialDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke journal partial match',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 10 },
        { accountId: arAccount.id, credit: 10 },
      ],
    },
  });
  const journalPartialPosted = await submitAndApproveGlJournal(
    token,
    journalPartialDraft.id,
  );
  const cashDebit10Line = (journalPartialPosted.lines ?? []).find(
    (line) => line.accountId === cashAccount.id && Number(line.debit) === 10,
  );
  const journalPartialStatement = await req('/bank-statements', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccount.id,
      statementDate: journalEntryDate,
      openingBalance: 0,
      closingBalance: 10,
      lines: [
        {
          txnDate: journalEntryDate,
          amount: 4,
          memo: 'smoke jl partial a',
        },
        {
          txnDate: journalEntryDate,
          amount: 6,
          memo: 'smoke jl partial b',
        },
      ],
    },
  });
  const journalPartialMatchA = await req(
    `/bank-statements/${journalPartialStatement.id}/match`,
    {
      method: 'POST',
      token,
      body: {
        lineId: journalPartialStatement.lines[0].id,
        journalLineId: cashDebit10Line.id,
        amount: 4,
      },
    },
  );
  const candidatesAfterPartialA = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const openAfterPartialA = (
    Array.isArray(candidatesAfterPartialA) ? candidatesAfterPartialA : []
  ).find((row) => row.journalLineId === cashDebit10Line.id);
  const journalPartialMatchB = await req(
    `/bank-statements/${journalPartialStatement.id}/match`,
    {
      method: 'POST',
      token,
      body: {
        lineId: journalPartialStatement.lines[1].id,
        journalLineId: cashDebit10Line.id,
        amount: 6,
      },
    },
  );
  const journalPartialCompleted = await req(
    `/bank-statements/${journalPartialStatement.id}/complete`,
    { method: 'POST', token },
  );
  const candidatesAfterFull = await req(
    `/bank-accounts/${bankAccount.id}/recon-candidates?from=${encodeURIComponent(journalEntryDate)}&to=${encodeURIComponent(journalEntryDate)}`,
    { token },
  );
  const stillOpenAfterFull = (
    Array.isArray(candidatesAfterFull) ? candidatesAfterFull : []
  ).find((row) => row.journalLineId === cashDebit10Line.id);
  results.push({
    step: 'bank-statement-journal-partial-match',
    ok:
      journalPartialMatchA.lines?.some(
        (line) =>
          line.matchedJournalLineId === cashDebit10Line.id &&
          Number(line.amount) === 4,
      ) &&
      Number(openAfterPartialA?.openAmount) === 6 &&
      Number(openAfterPartialA?.matchedAmount) === 4 &&
      journalPartialMatchB.lines?.every((line) =>
        Boolean(line.matchedJournalLineId),
      ) &&
      journalPartialCompleted.status === 'RECONCILED' &&
      stillOpenAfterFull == null,
    openAfterPartialA: openAfterPartialA?.openAmount,
    status: journalPartialCompleted?.status,
  });

  const reversedJournal = await req(`/gl/journals/${postedAfterReopen.id}/reverse`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'reverse-gl-journal',
    ok:
      reversedJournal.status === 'POSTED' &&
      reversedJournal.reversesJournalId === postedAfterReopen.id &&
      Number(reversedJournal.lines?.find((l) => l.accountId === cashAccount.id)?.credit) ===
        2,
    status: reversedJournal?.status,
    reversesJournalId: reversedJournal?.reversesJournalId,
  });

  let reverseTwiceBlocked = false;
  try {
    await req(`/gl/journals/${postedAfterReopen.id}/reverse`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    reverseTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'reverse-gl-journal-twice-blocked',
    ok: reverseTwiceBlocked,
  });

  const arAgingAfterIssue = await req('/finance/ar-aging', { token });
  const arLineAfterIssue = (arAgingAfterIssue.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-issue',
    ok:
      Boolean(arLineAfterIssue) &&
      Number(arLineAfterIssue.openAmount) === expectedSalesInvoiceTotal &&
      ['0_30', '31_60', '61_90', '90_plus'].includes(arLineAfterIssue.bucket) &&
      Number(arAgingAfterIssue.totalOpenAmount) >= expectedSalesInvoiceTotal,
    openAmount: arLineAfterIssue?.openAmount,
    bucket: arLineAfterIssue?.bucket,
  });

  const dashboardAfterAr = await req('/dashboard/summary', { token });
  results.push({
    step: 'dashboard-summary-ar-open',
    ok:
      Number(dashboardAfterAr.finance?.arOpenCount) >= 1 &&
      Number(dashboardAfterAr.finance?.arOpenAmount) >= expectedSalesInvoiceTotal &&
      typeof dashboardAfterAr.purchase?.submitted === 'number' &&
      typeof dashboardAfterAr.sales?.confirmed === 'number' &&
      typeof dashboardAfterAr.inventory?.reorderSuggestionCount === 'number',
    arOpenCount: dashboardAfterAr.finance?.arOpenCount,
    arOpenAmount: dashboardAfterAr.finance?.arOpenAmount,
  });

  let unshipWithActiveInvoiceBlocked = false;
  try {
    await req(`/sales-orders/${completeSo.id}/unship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unshipWithActiveInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-with-active-invoice-blocked',
    ok: unshipWithActiveInvoiceBlocked,
  });

  let duplicateSalesInvoiceBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: completeSo.id },
    });
  } catch (error) {
    duplicateSalesInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-sales-invoice-blocked',
    ok: duplicateSalesInvoiceBlocked,
  });

  const partialPayAmount = Number((expectedSalesInvoiceTotal / 2).toFixed(4));
  const remainderPayAmount = Number(
    (expectedSalesInvoiceTotal - partialPayAmount).toFixed(4),
  );
  const partiallyPaidSalesInvoice = await req(
    `/sales-invoices/${salesInvoice.id}/payments`,
    {
      method: 'POST',
      token,
      body: { amount: partialPayAmount, notes: 'partial AR' },
    },
  );
  results.push({
    step: 'partial-pay-sales-invoice',
    ok:
      partiallyPaidSalesInvoice.status === 'PARTIALLY_PAID' &&
      Number(partiallyPaidSalesInvoice.paidAmount) === partialPayAmount,
    status: partiallyPaidSalesInvoice.status,
    paidAmount: partiallyPaidSalesInvoice.paidAmount,
  });

  const arAgingAfterPartial = await req('/finance/ar-aging', { token });
  const arLineAfterPartial = (arAgingAfterPartial.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-partial-pay',
    ok:
      Boolean(arLineAfterPartial) &&
      Number(arLineAfterPartial.openAmount) === remainderPayAmount &&
      arLineAfterPartial.status === 'PARTIALLY_PAID',
    openAmount: arLineAfterPartial?.openAmount,
  });

  const paidSalesInvoice = await req(`/sales-invoices/${salesInvoice.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: remainderPayAmount },
  });
  results.push({
    step: 'pay-sales-invoice',
    ok:
      paidSalesInvoice.status === 'PAID' &&
      Number(paidSalesInvoice.paidAmount) === expectedSalesInvoiceTotal,
    status: paidSalesInvoice.status,
    paidAmount: paidSalesInvoice.paidAmount,
  });

  const arAgingAfterPaid = await req('/finance/ar-aging', { token });
  const arLineAfterPaid = (arAgingAfterPaid.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-paid-cleared',
    ok: !arLineAfterPaid,
  });

  let cancelPaidSalesInvoiceBlocked = false;
  try {
    await req(`/sales-invoices/${salesInvoice.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPaidSalesInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-sales-invoice-blocked',
    ok: cancelPaidSalesInvoiceBlocked,
  });

  // P1: a partially shipped order can be invoiced in segments. The second
  // shipment must be invoiceable, while the first invoice total stays fixed.
  // The uninvoiced remainder still counts toward credit exposure.
  const splitInvoiceCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `CUST-SPLIT-${Date.now()}`,
      name: 'Smoke Split Invoice',
      creditLimit: 100,
    },
  });
  const splitInvoiceSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: splitInvoiceCustomer.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 25 }],
    },
  });
  const confirmedSplitSo = await submitAndApproveSalesOrder(
    token,
    splitInvoiceSo.id,
    warehouse.id,
  );
  const splitSoLineId = confirmedSplitSo.lines[0].id;
  const splitShipFirst = await req(`/sales-orders/${splitInvoiceSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: splitSoLineId, quantity: 1 }],
    },
  });
  results.push({
    step: 'ship-first-segment-for-split-invoice',
    ok: splitShipFirst.status === 'PARTIALLY_SHIPPED',
    status: splitShipFirst.status,
  });

  const splitFirstDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: splitInvoiceSo.id },
  });
  results.push({
    step: 'create-first-segment-invoice-draft',
    ok:
      splitFirstDraft.status === 'DRAFT' &&
      Number(splitFirstDraft.totalAmount) === 25,
    totalAmount: splitFirstDraft.totalAmount,
  });

  let secondDraftBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: splitInvoiceSo.id },
    });
  } catch (error) {
    secondDraftBlocked = error.status === 400;
  }
  results.push({
    step: 'second-draft-invoice-blocked',
    ok: secondDraftBlocked,
  });

  const splitFirstIssued = await submitAndApproveSalesInvoice(
    token,
    splitFirstDraft.id,
  );
  results.push({
    step: 'issue-first-segment-invoice',
    ok:
      splitFirstIssued.status === 'ISSUED' &&
      Number(splitFirstIssued.totalAmount) === 25,
    totalAmount: splitFirstIssued.totalAmount,
  });

  const splitCreditProbe = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: splitInvoiceCustomer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 10 }],
    },
  });
  let splitCreditBlocked = false;
  let splitCreditMessage = '';
  try {
    await req(`/sales-orders/${splitCreditProbe.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', splitCreditProbe.id);
  } catch (error) {
    splitCreditBlocked = error.status === 400;
    splitCreditMessage = apiErrorMessage(error);
  }
  await req(`/sales-orders/${splitCreditProbe.id}/cancel`, { method: 'POST', token });
  results.push({
    step: 'credit-counts-uninvoiced-remainder-after-partial-invoice',
    ok:
      splitCreditBlocked &&
      /credit limit|信用额度/i.test(splitCreditMessage) &&
      /open SO 75|未结销售单 75/i.test(splitCreditMessage),
    message: splitCreditMessage,
  });

  const splitShipRest = await req(`/sales-orders/${splitInvoiceSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: splitSoLineId, quantity: 3 }],
    },
  });
  results.push({
    step: 'ship-remaining-after-first-invoice',
    ok:
      splitShipRest.status === 'SHIPPED' &&
      Number(splitShipRest.lines?.[0]?.shippedQuantity) === 4,
    status: splitShipRest.status,
  });

  const splitSecondDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: splitInvoiceSo.id },
  });
  results.push({
    step: 'create-second-segment-invoice-draft',
    ok:
      splitSecondDraft.status === 'DRAFT' &&
      Number(splitSecondDraft.totalAmount) === 75,
    totalAmount: splitSecondDraft.totalAmount,
  });

  const splitSecondIssued = await submitAndApproveSalesInvoice(
    token,
    splitSecondDraft.id,
  );
  results.push({
    step: 'issue-second-segment-invoice',
    ok:
      splitSecondIssued.status === 'ISSUED' &&
      Number(splitSecondIssued.totalAmount) === 75,
    totalAmount: splitSecondIssued.totalAmount,
  });

  const splitFirstReloaded = await req(`/sales-invoices/${splitFirstDraft.id}`, {
    token,
  });
  results.push({
    step: 'first-invoice-total-unchanged',
    ok: Number(splitFirstReloaded.totalAmount) === 25,
    totalAmount: splitFirstReloaded.totalAmount,
  });

  let fullyInvoicedBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: splitInvoiceSo.id },
    });
  } catch (error) {
    fullyInvoicedBlocked = error.status === 400;
  }
  results.push({
    step: 'fully-invoiced-no-extra-invoice',
    ok: fullyInvoicedBlocked,
  });

  const expectedCreditNoteTotal = receivedSr.lines.reduce(
    (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
    0,
  );
  const creditNoteDraft = await req('/sales-credit-notes', {
    method: 'POST',
    token,
    body: { salesReturnId: salesReturn.id, notes: 'smoke CN' },
  });
  results.push({
    step: 'create-sales-credit-note-draft',
    ok:
      creditNoteDraft.status === 'DRAFT' &&
      creditNoteDraft.salesReturnId === salesReturn.id &&
      Number(creditNoteDraft.totalAmount) === expectedCreditNoteTotal,
    status: creditNoteDraft.status,
    totalAmount: creditNoteDraft.totalAmount,
  });

  const issuedCreditNote = await req(`/sales-credit-notes/${creditNoteDraft.id}/issue`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'issue-sales-credit-note',
    ok:
      issuedCreditNote.status === 'ISSUED' &&
      Number(issuedCreditNote.totalAmount) === expectedCreditNoteTotal &&
      Boolean(issuedCreditNote.issuedAt),
    status: issuedCreditNote.status,
  });

  const arAgingWithCreditNote = await req('/finance/ar-aging', { token });
  const cnAgingLine = arAgingWithCreditNote.lines?.find(
    (line) => line.docType === 'sales_credit_note' && line.id === issuedCreditNote.id,
  );
  results.push({
    step: 'finance-ar-aging-credit-note-signed',
    ok:
      Boolean(cnAgingLine) &&
      Number(cnAgingLine.openAmount) === -expectedCreditNoteTotal &&
      Number(arAgingWithCreditNote.noteOpenAmount) >= expectedCreditNoteTotal - 1e-9 &&
      Number(arAgingWithCreditNote.totalOpenAmount) <=
        Number(arAgingWithCreditNote.invoiceOpenAmount) + 1e-9,
    openAmount: cnAgingLine?.openAmount,
    noteOpenAmount: arAgingWithCreditNote.noteOpenAmount,
    invoiceOpenAmount: arAgingWithCreditNote.invoiceOpenAmount,
    totalOpenAmount: arAgingWithCreditNote.totalOpenAmount,
  });

  let duplicateCreditNoteBlocked = false;
  try {
    await req('/sales-credit-notes', {
      method: 'POST',
      token,
      body: { salesReturnId: salesReturn.id },
    });
  } catch (error) {
    duplicateCreditNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-sales-credit-note-blocked',
    ok: duplicateCreditNoteBlocked,
  });

  let cancelIssuedCreditNoteWithJournalBlocked = false;
  try {
    await req(`/sales-credit-notes/${creditNoteDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelIssuedCreditNoteWithJournalBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-sales-credit-note-with-journal-blocked',
    ok: cancelIssuedCreditNoteWithJournalBlocked,
  });

  const creditNote = issuedCreditNote;
  const partialCnRefund = Number((expectedCreditNoteTotal / 2).toFixed(4));
  const remainderCnRefund = Number(
    (expectedCreditNoteTotal - partialCnRefund).toFixed(4),
  );
  const partiallyRefundedCn = await req(`/sales-credit-notes/${creditNote.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: partialCnRefund, notes: 'partial CN refund' },
  });
  results.push({
    step: 'partial-refund-sales-credit-note',
    ok:
      creditNote.status === 'ISSUED' &&
      partiallyRefundedCn.status === 'PARTIALLY_PAID' &&
      Number(partiallyRefundedCn.paidAmount) === partialCnRefund,
    status: partiallyRefundedCn.status,
    paidAmount: partiallyRefundedCn.paidAmount,
  });

  const paidCreditNote = await req(`/sales-credit-notes/${creditNote.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: remainderCnRefund },
  });
  results.push({
    step: 'refund-sales-credit-note',
    ok:
      paidCreditNote.status === 'PAID' &&
      Number(paidCreditNote.paidAmount) === expectedCreditNoteTotal,
    status: paidCreditNote.status,
    paidAmount: paidCreditNote.paidAmount,
  });

  let cancelPaidCreditNoteBlocked = false;
  try {
    await req(`/sales-credit-notes/${creditNote.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPaidCreditNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-sales-credit-note-blocked',
    ok: cancelPaidCreditNoteBlocked,
  });

  const expectedPurchaseInvoiceTotal = completePo.lines.reduce(
    (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
    0,
  );
  const purchaseInvoice = await req('/purchase-invoices', {
    method: 'POST',
    token,
    body: { purchaseOrderId: completePo.id, notes: 'smoke AP' },
  });
  const issuedPurchaseInvoice = await submitAndApprovePurchaseInvoice(
    token,
    purchaseInvoice.id,
  );
  results.push({
    step: 'issue-purchase-invoice',
    ok:
      issuedPurchaseInvoice.status === 'ISSUED' &&
      Number(issuedPurchaseInvoice.totalAmount) === expectedPurchaseInvoiceTotal &&
      Boolean(issuedPurchaseInvoice.issuedAt),
    status: issuedPurchaseInvoice.status,
    totalAmount: issuedPurchaseInvoice.totalAmount,
  });

  const apAgingAfterIssue = await req('/finance/ap-aging', { token });
  const apLineAfterIssue = (apAgingAfterIssue.lines ?? []).find(
    (row) =>
      row.docType === 'purchase_invoice' && row.id === issuedPurchaseInvoice.id,
  );
  results.push({
    step: 'finance-ap-aging-after-issue',
    ok:
      Boolean(apLineAfterIssue) &&
      Number(apLineAfterIssue.openAmount) === expectedPurchaseInvoiceTotal &&
      ['0_30', '31_60', '61_90', '90_plus'].includes(apLineAfterIssue.bucket),
    openAmount: apLineAfterIssue?.openAmount,
    bucket: apLineAfterIssue?.bucket,
  });

  let unreceiveWithActiveInvoiceBlocked = false;
  try {
    await req(`/purchase-orders/${completePo.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreceiveWithActiveInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-with-active-invoice-blocked',
    ok: unreceiveWithActiveInvoiceBlocked,
  });

  let duplicatePurchaseInvoiceBlocked = false;
  try {
    await req('/purchase-invoices', {
      method: 'POST',
      token,
      body: { purchaseOrderId: completePo.id },
    });
  } catch (error) {
    duplicatePurchaseInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-purchase-invoice-blocked',
    ok: duplicatePurchaseInvoiceBlocked,
  });

  const paidPurchaseInvoice = await req(
    `/purchase-invoices/${purchaseInvoice.id}/payments`,
    {
      method: 'POST',
      token,
      body: { amount: expectedPurchaseInvoiceTotal },
    },
  );
  results.push({
    step: 'pay-purchase-invoice',
    ok:
      paidPurchaseInvoice.status === 'PAID' &&
      Number(paidPurchaseInvoice.paidAmount) === expectedPurchaseInvoiceTotal,
    status: paidPurchaseInvoice.status,
    paidAmount: paidPurchaseInvoice.paidAmount,
  });

  let cancelPaidPurchaseInvoiceBlocked = false;
  try {
    await req(`/purchase-invoices/${purchaseInvoice.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPaidPurchaseInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-purchase-invoice-blocked',
    ok: cancelPaidPurchaseInvoiceBlocked,
  });

  const expectedDebitNoteTotal = completePr.lines.reduce(
    (sum, line) => sum + Number(line.returnedQuantity) * Number(line.unitPrice),
    0,
  );
  const debitNote = await req('/purchase-debit-notes', {
    method: 'POST',
    token,
    body: { purchaseReturnId: purchaseReturn.id, notes: 'smoke DN' },
  });
  const issuedDebitNote = await req(`/purchase-debit-notes/${debitNote.id}/issue`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'issue-purchase-debit-note',
    ok:
      issuedDebitNote.status === 'ISSUED' &&
      issuedDebitNote.purchaseReturnId === purchaseReturn.id &&
      Number(issuedDebitNote.totalAmount) === expectedDebitNoteTotal &&
      Boolean(issuedDebitNote.issuedAt),
    status: issuedDebitNote.status,
    totalAmount: issuedDebitNote.totalAmount,
  });

  let duplicateDebitNoteBlocked = false;
  try {
    await req('/purchase-debit-notes', {
      method: 'POST',
      token,
      body: { purchaseReturnId: purchaseReturn.id },
    });
  } catch (error) {
    duplicateDebitNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-purchase-debit-note-blocked',
    ok: duplicateDebitNoteBlocked,
  });

  const paidDebitNote = await req(`/purchase-debit-notes/${debitNote.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: expectedDebitNoteTotal },
  });
  results.push({
    step: 'pay-purchase-debit-note',
    ok:
      paidDebitNote.status === 'PAID' &&
      Number(paidDebitNote.paidAmount) === expectedDebitNoteTotal,
    status: paidDebitNote.status,
    paidAmount: paidDebitNote.paidAmount,
  });

  let cancelPaidDebitNoteBlocked = false;
  try {
    await req(`/purchase-debit-notes/${debitNote.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPaidDebitNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-purchase-debit-note-blocked',
    ok: cancelPaidDebitNoteBlocked,
  });

  const levelsBeforeShortage = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const availableBeforeShortage = sumStockAvailable(
    levelsBeforeShortage,
    item.id,
    warehouse.id,
  );
  const shortageNeed = availableBeforeShortage + 3;
  const shortageSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: shortageNeed, unitPrice: 9 }],
    },
  });
  const shortagePreview = await req(
    `/sales-orders/${shortageSo.id}/purchase-shortage?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const shortageLine = shortagePreview.lines?.find((line) => line.itemId === item.id);
  results.push({
    step: 'sales-order-purchase-shortage',
    ok:
      shortagePreview.salesOrderId === shortageSo.id &&
      Number(shortageLine?.shortageQuantity) === 3 &&
      Number(shortageLine?.openQuantity) === shortageNeed,
    shortageQuantity: shortageLine?.shortageQuantity,
    availableQuantity: shortageLine?.availableQuantity,
  });

  const linkedPo = await req(`/sales-orders/${shortageSo.id}/purchase-orders`, {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
    },
  });
  results.push({
    step: 'create-po-from-sales-shortage',
    ok:
      linkedPo.status === 'DRAFT' &&
      linkedPo.salesOrderId === shortageSo.id &&
      Number(linkedPo.lines?.[0]?.quantity) === 3,
    status: linkedPo.status,
    salesOrderId: linkedPo.salesOrderId,
    quantity: linkedPo.lines?.[0]?.quantity,
  });

  let duplicateShortagePoBlocked = false;
  try {
    await req(`/sales-orders/${shortageSo.id}/purchase-orders`, {
      method: 'POST',
      token,
      body: { vendorId: vendor.id, warehouseId: warehouse.id },
    });
  } catch (error) {
    duplicateShortagePoBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-shortage-po-blocked',
    ok: duplicateShortagePoBlocked,
  });

  let cancelSoWithLinkedPoBlocked = false;
  try {
    await req(`/sales-orders/${shortageSo.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelSoWithLinkedPoBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-so-with-linked-po-blocked',
    ok: cancelSoWithLinkedPoBlocked,
  });

  await submitAndApprovePurchaseOrder(token, linkedPo.id);
  const receivedLinkedPo = await req(`/purchase-orders/${linkedPo.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'receive-po-from-sales-shortage',
    ok: receivedLinkedPo.status === 'RECEIVED',
    status: receivedLinkedPo.status,
  });

  const confirmedAfterPurchase = await submitAndApproveSalesOrder(
    token,
    shortageSo.id,
    warehouse.id,
  );
  results.push({
    step: 'confirm-so-after-shortage-purchase',
    ok:
      confirmedAfterPurchase.status === 'CONFIRMED' &&
      confirmedAfterPurchase.warehouseId === warehouse.id,
    status: confirmedAfterPurchase.status,
  });

  const cancelGuardSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: availableBeforeShortage + 5, unitPrice: 1 }],
    },
  });
  const cancelGuardPo = await req(`/sales-orders/${cancelGuardSo.id}/purchase-orders`, {
    method: 'POST',
    token,
    body: { vendorId: vendor.id, warehouseId: warehouse.id },
  });
  await req(`/purchase-orders/${cancelGuardPo.id}/cancel`, { method: 'POST', token });
  const cancelledGuardSo = await req(`/sales-orders/${cancelGuardSo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-so-after-linked-po-cancelled',
    ok: cancelledGuardSo.status === 'CANCELLED',
    status: cancelledGuardSo.status,
  });

  const stamp = Date.now().toString(36);
  const fgItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `FG-WO-${stamp}`,
      name: 'Smoke Finished Good',
      unit: 'pcs',
    },
  });
  const componentItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `CMP-WO-${stamp}`,
      name: 'Smoke Component',
      unit: 'pcs',
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: componentItem.id,
      warehouseId: warehouse.id,
      quantity: 20,
      reason: 'smoke manufacturing component stock',
    },
  });
  // A firm PO supplies the last unit price for WIP GL (issue qty × 2.5).
  const wipPricePoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        { itemId: componentItem.id, quantity: 1, unitPrice: 2.5 },
      ],
    },
  });
  const wipPricePo = await submitAndApprovePurchaseOrder(
    token,
    wipPricePoDraft.id,
  );
  results.push({
    step: 'work-order-wip-price-po',
    ok:
      wipPricePo.status === 'SUBMITTED' &&
      Number(wipPricePo.lines?.[0]?.unitPrice) === 2.5,
    status: wipPricePo?.status,
    unitPrice: wipPricePo?.lines?.[0]?.unitPrice,
  });
  const levelsBeforeMfg = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const componentQtyBefore = sumStockQty(levelsBeforeMfg, componentItem.id, warehouse.id);
  const fgQtyBefore = sumStockQty(levelsBeforeMfg, fgItem.id, warehouse.id);

  const bom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-${stamp}`,
      name: 'Smoke BOM',
      itemId: fgItem.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: componentItem.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-bom',
    ok:
      bom.isActive === true &&
      bom.itemId === fgItem.id &&
      Number(bom.outputQuantity) === 1 &&
      Number(bom.lines?.[0]?.quantity) === 2,
    id: bom?.id,
  });

  const workCenter = await req('/work-centers', {
    method: 'POST',
    token,
    body: {
      code: `WC-${stamp}`,
      name: 'Smoke Work Center',
      isActive: true,
      laborRatePerHour: 60,
      capacityMinutesPerDay: 480,
    },
  });
  results.push({
    step: 'create-work-center',
    ok:
      workCenter.code === `WC-${stamp}` &&
      workCenter.isActive === true &&
      Number(workCenter.laborRatePerHour) === 60 &&
      Number(workCenter.capacityMinutesPerDay) === 480,
    id: workCenter?.id,
    laborRatePerHour: workCenter?.laborRatePerHour,
    capacityMinutesPerDay: workCenter?.capacityMinutesPerDay,
  });

  const routing = await req('/routings', {
    method: 'POST',
    token,
    body: {
      code: `RT-${stamp}`,
      name: 'Smoke Routing',
      itemId: fgItem.id,
      isActive: true,
      operations: [
        {
          sequence: 10,
          workCenterId: workCenter.id,
          name: 'Cut',
          setupMinutes: 5,
          runMinutesPerUnit: 2,
        },
        {
          sequence: 20,
          workCenterId: workCenter.id,
          name: 'Assemble',
          setupMinutes: 0,
          runMinutesPerUnit: 3,
        },
      ],
    },
  });
  results.push({
    step: 'create-routing',
    ok:
      routing.isActive === true &&
      routing.itemId === fgItem.id &&
      (routing.operations?.length ?? 0) === 2 &&
      Number(routing.operations?.[0]?.sequence) === 10,
    id: routing?.id,
    opCount: routing?.operations?.length,
  });

  const workOrder = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 5,
      notes: 'smoke wo',
    },
  });
  const woOp0 = (workOrder.operations ?? []).find((op) => op.sequence === 10);
  results.push({
    step: 'create-work-order',
    ok:
      workOrder.status === 'DRAFT' &&
      workOrder.itemId === fgItem.id &&
      Number(workOrder.plannedQuantity) === 5 &&
      Number(workOrder.lines?.[0]?.requiredQuantity) === 10 &&
      Number(workOrder.lines?.[0]?.issuedQuantity) === 0 &&
      (workOrder.operations?.length ?? 0) === 2 &&
      Number(woOp0?.plannedMinutes) === 15 &&
      Number(woOp0?.laborAmount) === 15 &&
      Number(woOp0?.laborRatePerHour) === 60 &&
      woOp0?.status === 'PENDING',
    id: workOrder?.id,
    status: workOrder?.status,
    requiredQuantity: workOrder?.lines?.[0]?.requiredQuantity,
    opCount: workOrder?.operations?.length,
    plannedMinutes: woOp0?.plannedMinutes,
    laborAmount: woOp0?.laborAmount,
  });

  const releasedWo = await submitAndApproveWorkOrder(token, workOrder.id);
  results.push({
    step: 'release-work-order',
    ok: releasedWo.status === 'RELEASED',
    status: releasedWo?.status,
  });

  // Op10: 5+2×5=15; Op20: 0+3×5=15 → load 30 vs 480×7=3360
  const capacityLoad = await req(
    `/capacity/load?horizonDays=7&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const capacityRow = (capacityLoad.rows ?? []).find(
    (row) => row.workCenterId === workCenter.id,
  );
  results.push({
    step: 'capacity-load-after-release',
    ok:
      capacityLoad.horizonDays === 7 &&
      Number(capacityRow?.loadMinutes) === 30 &&
      Number(capacityRow?.capacityMinutes) === 3360 &&
      Math.abs(Number(capacityRow?.utilization) - 30 / 3360) < 0.0001 &&
      (capacityRow?.operations?.length ?? 0) === 2,
    loadMinutes: capacityRow?.loadMinutes,
    capacityMinutes: capacityRow?.capacityMinutes,
    utilization: capacityRow?.utilization,
    opCount: capacityRow?.operations?.length,
  });

  const capacitySchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 7,
      warehouseId: warehouse.id,
    },
  });
  const scheduledOps = capacitySchedule.operations ?? [];
  const allScheduledOnStart =
    scheduledOps.length === 2 &&
    scheduledOps.every((op) => op.scheduledDate === '2026-12-11');
  results.push({
    step: 'capacity-schedule-after-release',
    ok:
      capacitySchedule.startDate === '2026-12-11' &&
      capacitySchedule.horizonDays === 7 &&
      Number(capacitySchedule.scheduledCount) === 2 &&
      Number(capacitySchedule.unscheduledCount) === 0 &&
      allScheduledOnStart,
    scheduledCount: capacitySchedule.scheduledCount,
    unscheduledCount: capacitySchedule.unscheduledCount,
    dates: scheduledOps.map((op) => op.scheduledDate),
  });

  const capacityCalendar = await req(
    `/capacity/calendar?startDate=2026-12-11&horizonDays=7&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const day0 = (capacityCalendar.days ?? []).find(
    (day) => day.date === '2026-12-11',
  );
  const day0Center = (day0?.centers ?? []).find(
    (row) => row.workCenterId === workCenter.id,
  );
  results.push({
    step: 'capacity-calendar-after-schedule',
    ok:
      capacityCalendar.startDate === '2026-12-11' &&
      (capacityCalendar.unscheduled?.length ?? 0) === 0 &&
      Number(day0Center?.loadMinutes) === 30 &&
      (day0Center?.operations?.length ?? 0) === 2,
    loadMinutes: day0Center?.loadMinutes,
    opCount: day0Center?.operations?.length,
    unscheduled: capacityCalendar.unscheduled?.length,
  });

  const releasedOp =
    (releasedWo.operations ?? []).find((op) => op.sequence === 10) ??
    (workOrder.operations ?? []).find((op) => op.sequence === 10);
  const expectedLaborAmount = 15; // 15 min × 60/hour
  const afterOpComplete = await req(
    `/work-orders/${workOrder.id}/operations/${releasedOp.id}/complete`,
    { method: 'POST', token },
  );
  const doneOp = (afterOpComplete.operations ?? []).find(
    (op) => op.id === releasedOp.id,
  );
  results.push({
    step: 'work-order-operation-complete',
    ok:
      afterOpComplete.status === 'IN_PROGRESS' &&
      doneOp?.status === 'DONE' &&
      Number(doneOp?.plannedMinutes) === 15 &&
      Math.abs(Number(doneOp?.laborAmount) - expectedLaborAmount) < 0.0001 &&
      Math.abs(Number(afterOpComplete.wipAmount) - expectedLaborAmount) <
        0.0001,
    status: afterOpComplete?.status,
    opStatus: doneOp?.status,
    wipAmount: afterOpComplete?.wipAmount,
  });

  const laborSourceId = `${workOrder.id}#1`;
  const laborJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_labor&sourceId=${encodeURIComponent(laborSourceId)}`,
    { token },
  );
  const laborJournal = laborJournals.items.find(
    (row) =>
      row.sourceType === 'work_order_labor' && row.sourceId === laborSourceId,
  );
  const laborAccounts = await req('/gl/accounts', { token });
  const laborWipAccount = (
    Array.isArray(laborAccounts) ? laborAccounts : []
  ).find((row) => row.code === '1403');
  const laborExpenseAccount = (
    Array.isArray(laborAccounts) ? laborAccounts : []
  ).find((row) => row.code === '6602');
  const hasLaborWipDebit = (laborJournal?.lines ?? []).some(
    (line) =>
      line.accountId === laborWipAccount?.id &&
      Math.abs(Number(line.debit) - expectedLaborAmount) < 0.0001,
  );
  const hasLaborExpenseCredit = (laborJournal?.lines ?? []).some(
    (line) =>
      line.accountId === laborExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedLaborAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-labor',
    ok:
      Boolean(laborJournal) &&
      laborJournal.status === 'POSTED' &&
      hasLaborWipDebit &&
      hasLaborExpenseCredit,
    sourceId: laborJournal?.sourceId,
  });

  let overIssueBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/issue`, {
      method: 'POST',
      token,
      body: {
        lines: [
          {
            workOrderLineId: workOrder.lines[0].id,
            quantity: 11,
          },
        ],
      },
    });
  } catch (error) {
    overIssueBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-over-issue-blocked',
    ok: overIssueBlocked,
  });

  let completeWithoutIssueBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/complete`, {
      method: 'POST',
      token,
      body: { quantity: 1 },
    });
  } catch (error) {
    completeWithoutIssueBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-complete-without-issue-blocked',
    ok: completeWithoutIssueBlocked,
  });

  const backflushWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke backflush wo',
    },
  });
  await submitAndApproveWorkOrder(token, backflushWo.id);
  await completeAllWorkOrderOperations(token, backflushWo.id);
  const levelsBeforeBackflush = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const componentBeforeBackflush = sumStockQty(
    levelsBeforeBackflush,
    componentItem.id,
    warehouse.id,
  );
  const backflushed = await req(`/work-orders/${backflushWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 2, backflush: true },
  });
  const levelsAfterBackflush = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const componentAfterBackflush = sumStockQty(
    levelsAfterBackflush,
    componentItem.id,
    warehouse.id,
  );
  results.push({
    step: 'work-order-complete-backflush',
    ok:
      backflushed.status === 'COMPLETED' &&
      Number(backflushed.completedQuantity) === 2 &&
      Number(backflushed.lines?.[0]?.issuedQuantity) === 4 &&
      componentAfterBackflush === componentBeforeBackflush - 4,
    status: backflushed?.status,
    issuedQuantity: backflushed?.lines?.[0]?.issuedQuantity,
    componentDelta: componentBeforeBackflush - componentAfterBackflush,
  });

  const issuedWo = await req(`/work-orders/${workOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: workOrder.lines[0].id,
          quantity: 10,
        },
      ],
    },
  });
  const expectedWipIssueAmount = 25; // 10 × 2.5
  const expectedWipAfterIssue = expectedLaborAmount + expectedWipIssueAmount; // labor + materials
  results.push({
    step: 'issue-work-order',
    ok:
      issuedWo.status === 'IN_PROGRESS' &&
      Number(issuedWo.lines?.[0]?.issuedQuantity) === 10 &&
      Math.abs(Number(issuedWo.wipAmount) - expectedWipAfterIssue) < 0.0001,
    status: issuedWo?.status,
    issuedQuantity: issuedWo?.lines?.[0]?.issuedQuantity,
    wipAmount: issuedWo?.wipAmount,
  });

  const wipAccounts = await req('/gl/accounts', { token });
  const wipAccount = (Array.isArray(wipAccounts) ? wipAccounts : []).find(
    (row) => row.code === '1403',
  );
  const purchaseExpenseAccount = (
    Array.isArray(wipAccounts) ? wipAccounts : []
  ).find((row) => row.code === '6401');
  const fgAccount = (Array.isArray(wipAccounts) ? wipAccounts : []).find(
    (row) => row.code === '1405',
  );
  const issueSourceId = `${workOrder.id}#2`;
  const issueJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_issue&sourceId=${encodeURIComponent(issueSourceId)}`,
    { token },
  );
  const issueJournal = issueJournals.items.find(
    (row) =>
      row.sourceType === 'work_order_issue' && row.sourceId === issueSourceId,
  );
  const hasWipDebit = (issueJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wipAccount?.id &&
      Math.abs(Number(line.debit) - expectedWipIssueAmount) < 0.0001,
  );
  const hasExpenseCredit = (issueJournal?.lines ?? []).some(
    (line) =>
      line.accountId === purchaseExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedWipIssueAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-issue',
    ok:
      Boolean(wipAccount) &&
      Boolean(purchaseExpenseAccount) &&
      Boolean(issueJournal) &&
      issueJournal.status === 'POSTED' &&
      hasWipDebit &&
      hasExpenseCredit,
    sourceId: issueJournal?.sourceId,
    wipAccountId: wipAccount?.id,
  });

  let cancelIssuedBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelIssuedBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-work-order-blocked',
    ok: cancelIssuedBlocked,
  });

  let completePendingOpsBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/complete`, {
      method: 'POST',
      token,
      body: { quantity: 5 },
    });
  } catch (error) {
    completePendingOpsBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-complete-pending-ops-blocked',
    ok: completePendingOpsBlocked,
  });

  // Op20: setup 0 + run 3×5 = 15 min × 60/hour = 15
  const expectedLaborOp20 = 15;
  const afterAllOps = await completeAllWorkOrderOperations(token, workOrder.id);
  const expectedWipBeforeComplete =
    expectedWipAfterIssue + expectedLaborOp20;
  results.push({
    step: 'work-order-all-operations-done',
    ok:
      (afterAllOps.operations ?? []).every((op) => op.status === 'DONE') &&
      Math.abs(Number(afterAllOps.wipAmount) - expectedWipBeforeComplete) <
        0.0001,
    wipAmount: afterAllOps?.wipAmount,
    pendingOps: (afterAllOps.operations ?? []).filter(
      (op) => op.status === 'PENDING',
    ).length,
  });

  const completedWo = await req(`/work-orders/${workOrder.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 5 },
  });
  results.push({
    step: 'complete-work-order',
    ok:
      completedWo.status === 'COMPLETED' &&
      Number(completedWo.completedQuantity) === 5 &&
      Math.abs(Number(completedWo.wipAmount) - 0) < 0.0001,
    status: completedWo?.status,
    completedQuantity: completedWo?.completedQuantity,
    wipAmount: completedWo?.wipAmount,
  });

  // labor#1 + issue#2 + labor#3 + complete#4
  const completeSourceId = `${workOrder.id}#4`;
  const completeJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_complete&sourceId=${encodeURIComponent(completeSourceId)}`,
    { token },
  );
  const completeJournal = completeJournals.items.find(
    (row) =>
      row.sourceType === 'work_order_complete' &&
      row.sourceId === completeSourceId,
  );
  const hasFgDebit = (completeJournal?.lines ?? []).some(
    (line) =>
      line.accountId === fgAccount?.id &&
      Math.abs(Number(line.debit) - expectedWipBeforeComplete) < 0.0001,
  );
  const hasWipCredit = (completeJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wipAccount?.id &&
      Math.abs(Number(line.credit) - expectedWipBeforeComplete) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-complete',
    ok:
      Boolean(fgAccount) &&
      Boolean(completeJournal) &&
      completeJournal.status === 'POSTED' &&
      hasFgDebit &&
      hasWipCredit,
    sourceId: completeJournal?.sourceId,
    fgAccountId: fgAccount?.id,
  });

  const levelsAfterMfg = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const componentQtyAfter = sumStockQty(levelsAfterMfg, componentItem.id, warehouse.id);
  const fgQtyAfter = sumStockQty(levelsAfterMfg, fgItem.id, warehouse.id);
  results.push({
    step: 'work-order-stock-levels',
    ok:
      // 4 components were backflushed and 10 more issued for the main WO.
      Math.abs(componentQtyAfter - (componentQtyBefore - 14)) < 1e-9 &&
      Math.abs(fgQtyAfter - (fgQtyBefore + 7)) < 1e-9,
    componentBefore: componentQtyBefore,
    componentAfter: componentQtyAfter,
    fgBefore: fgQtyBefore,
    fgAfter: fgQtyAfter,
  });

  // 2 FG already came from the backflush run, so complete adds 5 on top of 2.
  // Unit cost is the blend of those 2 @ 25/2 and 5 @ 55/5 = 80/7.
  const expectedFgUnitCost = 80 / 7;
  const fgItemAfterMfg = await req(`/items/${fgItem.id}`, { token });
  results.push({
    step: 'fg-unit-cost-after-wo-complete',
    ok:
      Math.abs(Number(fgItemAfterMfg.unitCost) - expectedFgUnitCost) < 0.0001,
    unitCost: fgItemAfterMfg?.unitCost,
    expected: expectedFgUnitCost,
  });

  const cogsShipQty = 2;
  const expectedShipCogs = expectedFgUnitCost * cogsShipQty;
  const cogsSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      warehouseId: warehouse.id,
      lines: [
        { itemId: fgItem.id, quantity: cogsShipQty, unitPrice: 20 },
      ],
    },
  });
  await submitAndApproveSalesOrder(token, cogsSo.id, warehouse.id);
  const cogsShipped = await req(`/sales-orders/${cogsSo.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'ship-fg-so-for-cogs',
    ok: cogsShipped.status === 'SHIPPED',
    status: cogsShipped?.status,
  });

  const shipCogsSourceId = `${cogsSo.id}#1`;
  const shipCogsJournals = await reqPaged(
    `/gl/journals?sourceType=sales_order_ship&sourceId=${encodeURIComponent(shipCogsSourceId)}`,
    { token },
  );
  const shipCogsJournal = shipCogsJournals.items.find(
    (row) =>
      row.sourceType === 'sales_order_ship' &&
      row.sourceId === shipCogsSourceId,
  );
  const cogsAccounts = await req('/gl/accounts', { token });
  const cogsExpenseAccount = (
    Array.isArray(cogsAccounts) ? cogsAccounts : []
  ).find((row) => row.code === '6402');
  const cogsFgAccount = (Array.isArray(cogsAccounts) ? cogsAccounts : []).find(
    (row) => row.code === '1405',
  );
  const hasCogsDebit = (shipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsExpenseAccount?.id &&
      Math.abs(Number(line.debit) - expectedShipCogs) < 0.0001,
  );
  const hasFgCredit = (shipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsFgAccount?.id &&
      Math.abs(Number(line.credit) - expectedShipCogs) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-sales-ship-cogs',
    ok:
      Boolean(cogsExpenseAccount) &&
      Boolean(shipCogsJournal) &&
      shipCogsJournal.status === 'POSTED' &&
      hasCogsDebit &&
      hasFgCredit,
    sourceId: shipCogsJournal?.sourceId,
    expected: expectedShipCogs,
  });

  const cogsUnshipped = await req(`/sales-orders/${cogsSo.id}/unship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const unshipCogsSourceId = `${cogsSo.id}#2`;
  const unshipCogsJournals = await reqPaged(
    `/gl/journals?sourceType=sales_order_unship&sourceId=${encodeURIComponent(unshipCogsSourceId)}`,
    { token },
  );
  const unshipCogsJournal = unshipCogsJournals.items.find(
    (row) =>
      row.sourceType === 'sales_order_unship' &&
      row.sourceId === unshipCogsSourceId,
  );
  const hasUnshipFgDebit = (unshipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsFgAccount?.id &&
      Math.abs(Number(line.debit) - expectedShipCogs) < 0.0001,
  );
  const hasUnshipCogsCredit = (unshipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedShipCogs) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-sales-unship-cogs',
    ok:
      cogsUnshipped.status === 'CONFIRMED' &&
      Boolean(unshipCogsJournal) &&
      unshipCogsJournal.status === 'POSTED' &&
      hasUnshipFgDebit &&
      hasUnshipCogsCredit,
    status: cogsUnshipped?.status,
    sourceId: unshipCogsJournal?.sourceId,
  });

  const cancelableWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
    },
  });
  await submitAndApproveWorkOrder(token, cancelableWo.id);
  const cancelledWo = await req(`/work-orders/${cancelableWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-released-work-order',
    ok: cancelledWo.status === 'CANCELLED',
    status: cancelledWo?.status,
  });

  const permissionCatalogEarly = await req('/permissions', { token });
  const mfgPermissionKeys = new Set(
    (Array.isArray(permissionCatalogEarly) ? permissionCatalogEarly : []).map(
      (row) => `${row.resource}:${row.action}`,
    ),
  );
  results.push({
    step: 'manufacturing-permissions-seeded',
    ok:
      mfgPermissionKeys.has('bom:read') &&
      mfgPermissionKeys.has('bom:create') &&
      mfgPermissionKeys.has('work_order:read') &&
      mfgPermissionKeys.has('work_order:create') &&
      mfgPermissionKeys.has('work_center:read') &&
      mfgPermissionKeys.has('routing:read'),
  });
  results.push({
    step: 'approval-permissions-seeded',
    ok:
      mfgPermissionKeys.has('approval_request:read') &&
      mfgPermissionKeys.has('approval_request:update'),
  });

  // Multi-level BOM flatten + simple MRP → DRAFT PO
  const multiStamp = `${stamp}-ml`;
  const leafRaw = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `LEAF-${multiStamp}`,
      name: 'Smoke Leaf Raw',
      unit: 'pcs',
    },
  });
  const subAsm = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SUB-${multiStamp}`,
      name: 'Smoke Subassembly',
      unit: 'pcs',
    },
  });
  const multiFg = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `MFG-${multiStamp}`,
      name: 'Smoke Multi FG',
      unit: 'pcs',
    },
  });
  const subBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-SUB-${multiStamp}`,
      name: 'Smoke Sub BOM',
      itemId: subAsm.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: leafRaw.id, quantity: 3 }],
    },
  });
  const multiBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-FG-${multiStamp}`,
      name: 'Smoke Multi FG BOM',
      itemId: multiFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: subAsm.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-multi-level-boms',
    ok:
      subBom.isActive === true &&
      multiBom.isActive === true &&
      multiBom.lines?.[0]?.componentItemId === subAsm.id,
    subBomId: subBom?.id,
    multiBomId: multiBom?.id,
  });

  let bomCycleBlocked = false;
  try {
    await req(`/boms/${subBom.id}`, {
      method: 'PUT',
      token,
      body: {
        lines: [{ componentItemId: multiFg.id, quantity: 1 }],
      },
    });
  } catch (error) {
    bomCycleBlocked = error.status === 400;
  }
  results.push({
    step: 'multi-level-bom-cycle-blocked',
    ok: bomCycleBlocked,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 5,
      reason: 'smoke multi-level leaf stock',
    },
  });

  const multiWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
    },
  });
  const multiWoLeafLine = (multiWo.lines ?? []).find(
    (line) => line.componentItemId === leafRaw.id,
  );
  results.push({
    step: 'multi-level-wo-flattens-to-leaf',
    ok:
      multiWo.status === 'DRAFT' &&
      (multiWo.lines?.length ?? 0) === 1 &&
      multiWoLeafLine?.componentItemId === leafRaw.id &&
      Number(multiWoLeafLine?.requiredQuantity) === 12,
    lines: multiWo.lines?.length,
    requiredQuantity: multiWoLeafLine?.requiredQuantity,
  });
  await req(`/work-orders/${multiWo.id}/cancel`, { method: 'POST', token });

  const mrpPreview = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLeaf = (mrpPreview.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  results.push({
    step: 'mrp-net-requirements-leaf',
    ok:
      Number(mrpLeaf?.grossQuantity) === 12 &&
      Number(mrpLeaf?.availableQuantity) === 5 &&
      Number(mrpLeaf?.openPurchaseQuantity) === 0 &&
      Number(mrpLeaf?.netQuantity) === 7,
    grossQuantity: mrpLeaf?.grossQuantity,
    availableQuantity: mrpLeaf?.availableQuantity,
    netQuantity: mrpLeaf?.netQuantity,
  });

  const mrpDraftQty = Number(mrpLeaf?.netQuantity ?? 7);
  const mrpPoResult = await req('/mrp/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        {
          itemId: leafRaw.id,
          quantity: mrpDraftQty,
          unitPrice: 1,
        },
      ],
    },
  });
  const mrpPo = mrpPoResult.purchaseOrder ?? mrpPoResult;
  results.push({
    step: 'mrp-create-draft-po',
    ok:
      mrpPo.status === 'DRAFT' &&
      mrpPo.warehouseId === warehouse.id &&
      Array.isArray(mrpPo.lines) &&
      mrpPo.lines.some(
        (line) =>
          line.itemId === leafRaw.id && Number(line.quantity) === mrpDraftQty,
      ) &&
      Array.isArray(mrpPoResult.skippedMakePartItemIds) &&
      mrpPoResult.skippedMakePartItemIds.length === 0,
    number: mrpPo?.number,
    status: mrpPo?.status,
    warehouseId: mrpPo?.warehouseId,
  });

  const mrpAfterDraft = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLeafAfterDraft = (mrpAfterDraft.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  results.push({
    step: 'mrp-net-counts-draft-po-supply',
    ok:
      Number(mrpLeafAfterDraft?.openPurchaseQuantity) >= mrpDraftQty &&
      Number(mrpLeafAfterDraft?.netQuantity) ===
        Math.max(
          0,
          Number(mrpLeafAfterDraft?.grossQuantity ?? 0) -
            Number(mrpLeafAfterDraft?.availableQuantity ?? 0) -
            Number(mrpLeafAfterDraft?.openPurchaseQuantity ?? 0),
        ) &&
      Number(mrpLeafAfterDraft?.netQuantity) < Number(mrpLeaf?.netQuantity ?? 7),
    openPurchaseQuantity: mrpLeafAfterDraft?.openPurchaseQuantity,
    netQuantity: mrpLeafAfterDraft?.netQuantity,
  });

  await req(`/purchase-orders/${mrpPo.id}/cancel`, { method: 'POST', token });

  // LEAF MRP level-nets intermediate stock before cascading leaves:
  // FG×2 → sub gross 4; stock 1 sub → explode 3 → leaf gross 9 (was 12).
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: subAsm.id,
      warehouseId: warehouse.id,
      quantity: 1,
      reason: 'smoke MRP intermediate level-net stock',
    },
  });
  const mrpLevelNet = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLevelNetLeaf = (mrpLevelNet.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  const mrpLevelNetSub = (mrpLevelNet.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-leaf-level-nets-intermediate-stock',
    ok:
      Number(mrpLevelNetLeaf?.grossQuantity) === 9 &&
      mrpLevelNetSub === undefined,
    grossQuantity: mrpLevelNetLeaf?.grossQuantity,
    subInLines: Boolean(mrpLevelNetSub),
  });

  const stopAtMakeBom = await req(`/boms/${multiBom.id}`, {
    method: 'PUT',
    token,
    body: { explosionMode: 'STOP_AT_MAKE' },
  });
  results.push({
    step: 'bom-explosion-mode-stop-at-make',
    ok: stopAtMakeBom.explosionMode === 'STOP_AT_MAKE',
    explosionMode: stopAtMakeBom?.explosionMode,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 12,
      reason: 'smoke STOP_AT_MAKE child WO leaf stock',
    },
  });

  const childWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: subBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 4,
      notes: 'smoke child subassembly',
    },
  });
  const childLeafLine = (childWo.lines ?? []).find(
    (line) => line.componentItemId === leafRaw.id,
  );
  results.push({
    step: 'stop-at-make-child-wo-lines',
    ok:
      childWo.status === 'DRAFT' &&
      (childWo.lines?.length ?? 0) === 1 &&
      Number(childLeafLine?.requiredQuantity) === 12,
    requiredQuantity: childLeafLine?.requiredQuantity,
  });

  await submitAndApproveWorkOrder(token, childWo.id);
  await req(`/work-orders/${childWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: childLeafLine.id, quantity: 12 }],
    },
  });
  const childCompleted = await req(`/work-orders/${childWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 4 },
  });
  const subStockAfterChild = await req(
    `/stock-levels?itemId=${encodeURIComponent(subAsm.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const subOnHand = sumStockQty(subStockAfterChild, subAsm.id, warehouse.id);
  results.push({
    step: 'stop-at-make-child-wo-complete-stock',
    ok:
      childCompleted.status === 'COMPLETED' &&
      Number(childCompleted.completedQuantity) === 4 &&
      subOnHand === 5,
    status: childCompleted?.status,
    subOnHand,
  });

  const parentWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke parent STOP_AT_MAKE',
    },
  });
  const parentSubLine = (parentWo.lines ?? []).find(
    (line) => line.componentItemId === subAsm.id,
  );
  results.push({
    step: 'stop-at-make-parent-wo-stops-on-sub',
    ok:
      parentWo.status === 'DRAFT' &&
      (parentWo.lines?.length ?? 0) === 1 &&
      parentSubLine?.componentItemId === subAsm.id &&
      Number(parentSubLine?.requiredQuantity) === 4 &&
      !(parentWo.lines ?? []).some((line) => line.componentItemId === leafRaw.id),
    lines: parentWo.lines?.length,
    requiredQuantity: parentSubLine?.requiredQuantity,
  });

  await submitAndApproveWorkOrder(token, parentWo.id);
  await req(`/work-orders/${parentWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: parentSubLine.id, quantity: 4 }],
    },
  });
  const parentCompleted = await req(`/work-orders/${parentWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const subStockAfterParent = await req(
    `/stock-levels?itemId=${encodeURIComponent(subAsm.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const subOnHandAfterParent = sumStockQty(
    subStockAfterParent,
    subAsm.id,
    warehouse.id,
  );
  const fgStockAfterParent = await req(
    `/stock-levels?itemId=${encodeURIComponent(multiFg.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const fgOnHand = sumStockQty(fgStockAfterParent, multiFg.id, warehouse.id);
  results.push({
    step: 'stop-at-make-parent-wo-issue-complete',
    ok:
      parentCompleted.status === 'COMPLETED' &&
      Number(parentCompleted.completedQuantity) === 2 &&
      subOnHandAfterParent === 1 &&
      fgOnHand === 2,
    status: parentCompleted?.status,
    subOnHandAfterParent,
    fgOnHand,
  });

  const mrpStopPreview = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpSub = (mrpStopPreview.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-stop-at-make-nets-subassembly',
    ok:
      (mrpStopPreview.lines?.length ?? 0) === 1 &&
      Number(mrpSub?.grossQuantity) === 4 &&
      Number(mrpSub?.availableQuantity) === 1 &&
      Number(mrpSub?.netQuantity) === 3 &&
      !(mrpStopPreview.lines ?? []).some((line) => line.itemId === leafRaw.id),
    grossQuantity: mrpSub?.grossQuantity,
    netQuantity: mrpSub?.netQuantity,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 10,
      reason: 'smoke demand-mrp WO leaf stock',
    },
  });
  const demandWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: subBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke demand-mrp open WO',
    },
  });
  const demandWoLeaf = (demandWo.lines ?? []).find(
    (line) => line.componentItemId === leafRaw.id,
  );
  await submitAndApproveWorkOrder(token, demandWo.id);
  await req(`/work-orders/${demandWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: demandWoLeaf.id, quantity: 2 }],
    },
  });
  const demandWoPreview = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const demandWoLeafLine = (demandWoPreview.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  results.push({
    step: 'mrp-demand-open-wo-remaining',
    ok:
      demandWoPreview.workOrderCount === 1 &&
      Number(demandWoLeafLine?.grossQuantity) === 4 &&
      demandWoLeafLine?.hasActiveBom === false &&
      Number(demandWoLeafLine?.netQuantity) ===
        Math.max(
          0,
          4 -
            Number(demandWoLeafLine?.availableQuantity ?? 0) -
            Number(demandWoLeafLine?.openPurchaseQuantity ?? 0),
        ),
    grossQuantity: demandWoLeafLine?.grossQuantity,
    netQuantity: demandWoLeafLine?.netQuantity,
    availableQuantity: demandWoLeafLine?.availableQuantity,
  });

  const demandDraftPoResult = await req('/mrp/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        {
          itemId: leafRaw.id,
          quantity: Number(demandWoLeafLine?.netQuantity ?? 1) || 1,
          unitPrice: 1,
        },
      ],
    },
  });
  const demandDraftPo =
    demandDraftPoResult.purchaseOrder ?? demandDraftPoResult;
  const demandAfterDraft = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const demandAfterDraftLeaf = (demandAfterDraft.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  results.push({
    step: 'mrp-demand-draft-po-ignored-in-open',
    ok:
      demandDraftPo.status === 'DRAFT' &&
      Number(demandAfterDraftLeaf?.grossQuantity) ===
        Number(demandWoLeafLine?.grossQuantity) &&
      Number(demandAfterDraftLeaf?.netQuantity) ===
        Number(demandWoLeafLine?.netQuantity),
    beforeNet: demandWoLeafLine?.netQuantity,
    afterNet: demandAfterDraftLeaf?.netQuantity,
  });
  await req(`/purchase-orders/${demandDraftPo.id}/cancel`, {
    method: 'POST',
    token,
  });

  const demandSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: multiFg.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await submitAndApproveSalesOrder(token, demandSo.id, warehouse.id);
  const demandSoPreview = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: false,
      includeSalesOrders: true,
    },
  });
  const demandSoSub = (demandSoPreview.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-demand-open-so-stop-at-make',
    ok:
      Number(demandSoPreview.salesOrderCount) >= 1 &&
      Number(demandSoSub?.grossQuantity) === 2 &&
      demandSoSub?.hasActiveBom === true &&
      !(demandSoPreview.lines ?? []).some((line) => line.itemId === leafRaw.id),
    salesOrderCount: demandSoPreview.salesOrderCount,
    grossQuantity: demandSoSub?.grossQuantity,
    hasActiveBom: demandSoSub?.hasActiveBom,
  });

  const firmDemandSo = await req(`/sales-orders/${demandSo.id}`, { token });
  const pegSoLine = firmDemandSo.lines?.[0];
  const pegWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      salesOrderId: demandSo.id,
      salesOrderLineId: pegSoLine?.id,
      notes: 'smoke pegged wo',
    },
  });
  results.push({
    step: 'work-order-peg-so-line',
    ok:
      Boolean(pegWo?.id) &&
      pegWo.salesOrderId === demandSo.id &&
      pegWo.salesOrderLineId === pegSoLine?.id &&
      pegWo.status === 'DRAFT',
    salesOrderId: pegWo?.salesOrderId,
    salesOrderLineId: pegWo?.salesOrderLineId,
  });
  await submitAndApproveWorkOrder(token, pegWo.id);
  const pegCovered = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: true,
    },
  });
  const pegCoveredSub = (pegCovered.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-demand-pegged-wo-covers-so',
    ok:
      Number(pegCoveredSub?.grossQuantity) === 2 &&
      Number(demandSoSub?.grossQuantity) === 2,
    pegBothGross: pegCoveredSub?.grossQuantity,
    soOnlyGross: demandSoSub?.grossQuantity,
  });
  let pegOverBlocked = false;
  try {
    await req('/work-orders', {
      method: 'POST',
      token,
      body: {
        bomId: multiBom.id,
        warehouseId: warehouse.id,
        plannedQuantity: 1,
        salesOrderId: demandSo.id,
        salesOrderLineId: pegSoLine?.id,
        notes: 'smoke peg over capacity',
      },
    });
  } catch (error) {
    pegOverBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-peg-capacity-blocked',
    ok: pegOverBlocked,
  });
  await req(`/work-orders/${pegWo.id}/cancel`, { method: 'POST', token });

  const coverWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke demand-mrp SO/WO cover',
    },
  });
  await submitAndApproveWorkOrder(token, coverWo.id);
  const demandBothCovered = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: true,
    },
  });
  const coveredSub = (demandBothCovered.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  const coverWoOnly = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const coverWoOnlySub = (coverWoOnly.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-demand-so-wo-fg-cover-no-double-count',
    ok:
      Number(coverWoOnlySub?.grossQuantity) === 2 &&
      Number(coveredSub?.grossQuantity) === 2 &&
      Number(demandSoSub?.grossQuantity) === 2,
    coverWoOnlyGross: coverWoOnlySub?.grossQuantity,
    bothGross: coveredSub?.grossQuantity,
    soOnlyGross: demandSoSub?.grossQuantity,
  });
  await req(`/work-orders/${coverWo.id}/cancel`, { method: 'POST', token });

  let makePartPoBlocked = false;
  try {
    await req('/mrp/purchase-orders', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        warehouseId: warehouse.id,
        lines: [{ itemId: subAsm.id, quantity: 2, unitPrice: 1 }],
      },
    });
  } catch (error) {
    makePartPoBlocked = error.status === 400;
  }
  results.push({
    step: 'mrp-demand-skip-make-part-po',
    ok: makePartPoBlocked,
  });

  await req(`/sales-orders/${demandSo.id}/cancel`, { method: 'POST', token });
  await req(`/work-orders/${demandWo.id}/cancel`, { method: 'POST', token }).catch(
    () => null,
  );
  // Issued WO cannot cancel; complete remaining coverage then leave COMPLETED.
  const demandWoOpen = await req(`/work-orders/${demandWo.id}`, { token });
  if (
    demandWoOpen.status === 'IN_PROGRESS' ||
    demandWoOpen.status === 'RELEASED'
  ) {
    const remLine = (demandWoOpen.lines ?? []).find(
      (line) => line.componentItemId === leafRaw.id,
    );
    const rem =
      Number(remLine?.requiredQuantity ?? 0) -
      Number(remLine?.issuedQuantity ?? 0);
    if (rem > 1e-9) {
      await req(`/work-orders/${demandWo.id}/issue`, {
        method: 'POST',
        token,
        body: {
          lines: [{ workOrderLineId: remLine.id, quantity: rem }],
        },
      });
    }
    const remComplete =
      Number(demandWoOpen.plannedQuantity) -
      Number(demandWoOpen.completedQuantity);
    if (remComplete > 1e-9) {
      await req(`/work-orders/${demandWo.id}/complete`, {
        method: 'POST',
        token,
        body: { quantity: remComplete },
      });
    }
  }

  const hrOrgs = await req('/organizations', { token });
  const hrOrg =
    (Array.isArray(hrOrgs) ? hrOrgs : []).find((row) => row.code === 'HQ') ??
    (Array.isArray(hrOrgs) ? hrOrgs : [])[0];
  const meForHr = await req('/auth/me', { token });
  const smokeEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-${Date.now().toString(36)}`,
      name: 'Smoke Employee',
      organizationId: hrOrg.id,
      userId: meForHr.id,
      status: 'ACTIVE',
      hireDate: '2026-01-15',
      baseSalary: 2175,
      pieceRate: 10,
      commissionRate: 10,
      siEmployeeRate: 8,
      siEmployerRate: 16,
      hfEmployeeRate: 7,
      hfEmployerRate: 7,
    },
  });
  results.push({
    step: 'create-employee',
    ok:
      Boolean(smokeEmployee?.id) &&
      smokeEmployee.organizationId === hrOrg.id &&
      smokeEmployee.userId === meForHr.id &&
      smokeEmployee.status === 'ACTIVE' &&
      Number(smokeEmployee.baseSalary) === 2175 &&
      Number(smokeEmployee.pieceRate) === 10 &&
      Number(smokeEmployee.commissionRate) === 10 &&
      Number(smokeEmployee.siEmployeeRate) === 8 &&
      Number(smokeEmployee.siEmployerRate) === 16 &&
      Number(smokeEmployee.hfEmployeeRate) === 7 &&
      Number(smokeEmployee.hfEmployerRate) === 7,
    id: smokeEmployee?.id,
    code: smokeEmployee?.code,
    baseSalary: smokeEmployee?.baseSalary,
    pieceRate: smokeEmployee?.pieceRate,
    commissionRate: smokeEmployee?.commissionRate,
    siEmployeeRate: smokeEmployee?.siEmployeeRate,
    hfEmployeeRate: smokeEmployee?.hfEmployeeRate,
  });

  const workDate = '2026-12-01';
  const attendance = await req('/attendance-records', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      workDate,
      status: 'PRESENT',
      hours: 8,
      notes: 'smoke day',
    },
  });
  results.push({
    step: 'create-attendance-record',
    ok:
      attendance.employeeId === smokeEmployee.id &&
      attendance.workDate === workDate &&
      attendance.status === 'PRESENT' &&
      Number(attendance.hours) === 8,
    id: attendance?.id,
  });

  let duplicateAttendanceBlocked = false;
  try {
    await req('/attendance-records', {
      method: 'POST',
      token,
      body: {
        employeeId: smokeEmployee.id,
        workDate,
        status: 'ABSENT',
      },
    });
  } catch (error) {
    duplicateAttendanceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-attendance-same-day-blocked',
    ok: duplicateAttendanceBlocked,
  });

  const punchWorkDate = '2026-12-02';
  const punchImport = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T01:00:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-in`,
        },
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T10:00:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-out`,
        },
      ],
    },
  });
  results.push({
    step: 'punch-import-create-attendance',
    ok:
      Number(punchImport.imported) === 2 &&
      Number(punchImport.attendanceUpserted) === 1 &&
      Number(punchImport.skipped) === 0,
    imported: punchImport?.imported,
    attendanceUpserted: punchImport?.attendanceUpserted,
  });

  const punchImportDup = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T01:05:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-in`,
        },
      ],
    },
  });
  results.push({
    step: 'punch-import-external-key-skip',
    ok:
      Number(punchImportDup.imported) === 0 &&
      Number(punchImportDup.skipped) === 1 &&
      Number(punchImportDup.attendanceUpserted) === 0,
    skipped: punchImportDup?.skipped,
  });

  const punchesListed = await reqPaged(
    `/attendance/punches?employeeId=${encodeURIComponent(smokeEmployee.id)}&from=${punchWorkDate}&to=${punchWorkDate}`,
    { token },
  );
  const punchDayAttendance = await reqPaged(
    `/attendance-records?employeeId=${encodeURIComponent(smokeEmployee.id)}&from=${punchWorkDate}&to=${punchWorkDate}`,
    { token },
  );
  results.push({
    step: 'punch-list-and-day-present',
    ok:
      (punchesListed.items?.length ?? 0) >= 2 &&
      punchDayAttendance.items?.some(
        (row) =>
          row.workDate === punchWorkDate &&
          row.status === 'PRESENT' &&
          row.notes === 'punch_import',
      ),
    punchCount: punchesListed.items?.length,
  });

  const leavePolicies = await req('/leave-policies', { token });
  const annualPolicy = (Array.isArray(leavePolicies) ? leavePolicies : []).find(
    (row) => row.leaveType === 'ANNUAL',
  );
  results.push({
    step: 'leave-policy-annual-seeded',
    ok: Boolean(annualPolicy) && Number(annualPolicy.annualDays) === 10,
    annualDays: annualPolicy?.annualDays,
  });

  const leaveBalancesBefore = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026`,
    { token },
  );
  const annualBalanceBefore = (
    Array.isArray(leaveBalancesBefore) ? leaveBalancesBefore : []
  ).find((row) => row.leaveType === 'ANNUAL' && row.year === 2026);
  results.push({
    step: 'leave-balance-ensure-annual',
    ok:
      Boolean(annualBalanceBefore) &&
      Number(annualBalanceBefore.grantedDays) === 10 &&
      Number(annualBalanceBefore.usedDays) === 0 &&
      Number(annualBalanceBefore.remainingDays) === 10,
    grantedDays: annualBalanceBefore?.grantedDays,
    remainingDays: annualBalanceBefore?.remainingDays,
  });

  let leaveDaysOverSpanBlocked = false;
  try {
    await req('/leave-requests', {
      method: 'POST',
      token,
      body: {
        employeeId: smokeEmployee.id,
        leaveType: 'ANNUAL',
        startDate: '2026-12-08',
        endDate: '2026-12-09',
        days: 3,
        reason: 'smoke leave days over span',
      },
    });
  } catch (error) {
    leaveDaysOverSpanBlocked = error.status === 400;
  }
  results.push({
    step: 'leave-days-over-calendar-span-blocked',
    ok: leaveDaysOverSpanBlocked,
  });

  const annualLeaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'ANNUAL',
      startDate: '2026-12-08',
      endDate: '2026-12-09',
      days: 2,
      reason: 'smoke annual leave',
    },
  });
  const annualLeaveSubmitted = await req(
    `/leave-requests/${annualLeaveDraft.id}/submit`,
    {
      method: 'POST',
      token,
    },
  );
  const annualLeavePending = await findPendingApproval(
    token,
    'LEAVE_REQUEST',
    annualLeaveDraft.id,
  );
  results.push({
    step: 'leave-submit-creates-pending-approval',
    ok:
      annualLeaveSubmitted.status === 'SUBMITTED' &&
      annualLeavePending.status === 'PENDING' &&
      annualLeavePending.documentType === 'LEAVE_REQUEST',
    leaveStatus: annualLeaveSubmitted?.status,
    approvalStatus: annualLeavePending?.status,
  });
  await approveDocument(token, 'LEAVE_REQUEST', annualLeaveDraft.id);
  const annualLeaveApproved = await req(
    `/leave-requests/${annualLeaveDraft.id}`,
    { token },
  );
  const leaveBalancesAfterApprove = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=ANNUAL`,
    { token },
  );
  const annualBalanceAfterApprove = (
    Array.isArray(leaveBalancesAfterApprove) ? leaveBalancesAfterApprove : []
  ).find((row) => row.leaveType === 'ANNUAL');
  results.push({
    step: 'leave-balance-consume-on-approve',
    ok:
      annualLeaveApproved.status === 'APPROVED' &&
      Number(annualBalanceAfterApprove?.usedDays) === 2 &&
      Number(annualBalanceAfterApprove?.remainingDays) === 8,
    usedDays: annualBalanceAfterApprove?.usedDays,
    remainingDays: annualBalanceAfterApprove?.remainingDays,
  });

  const overLimitLeave = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'ANNUAL',
      startDate: '2026-12-15',
      endDate: '2026-12-23',
      days: 9,
      reason: 'smoke over limit',
    },
  });
  await req(`/leave-requests/${overLimitLeave.id}/submit`, {
    method: 'POST',
    token,
  });
  let overLimitApproveBlocked = false;
  try {
    await req(`/leave-requests/${overLimitLeave.id}/approve`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    overLimitApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'leave-balance-over-limit-approve-blocked',
    ok: overLimitApproveBlocked,
  });
  await req(`/leave-requests/${overLimitLeave.id}/cancel`, {
    method: 'POST',
    token,
  });

  await req(`/leave-requests/${annualLeaveDraft.id}/cancel`, {
    method: 'POST',
    token,
  });
  const leaveBalancesAfterCancel = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=ANNUAL`,
    { token },
  );
  const annualBalanceAfterCancel = (
    Array.isArray(leaveBalancesAfterCancel) ? leaveBalancesAfterCancel : []
  ).find((row) => row.leaveType === 'ANNUAL');
  results.push({
    step: 'leave-balance-release-on-cancel',
    ok:
      Number(annualBalanceAfterCancel?.usedDays) === 0 &&
      Number(annualBalanceAfterCancel?.remainingDays) === 10,
    usedDays: annualBalanceAfterCancel?.usedDays,
    remainingDays: annualBalanceAfterCancel?.remainingDays,
  });

  const sickPolicy = await req('/leave-policies', {
    method: 'POST',
    token,
    body: {
      leaveType: 'SICK',
      annualDays: 12,
      accrualMode: 'MONTHLY',
      carryoverMaxDays: 5,
    },
  });
  results.push({
    step: 'leave-policy-monthly-sick',
    ok:
      sickPolicy.leaveType === 'SICK' &&
      sickPolicy.accrualMode === 'MONTHLY' &&
      Number(sickPolicy.annualDays) === 12 &&
      Number(sickPolicy.carryoverMaxDays) === 5,
    accrualMode: sickPolicy?.accrualMode,
    carryoverMaxDays: sickPolicy?.carryoverMaxDays,
  });

  // Use a fresh employee so no earlier default FULL balance can mask the
  // MONTHLY accrual behavior.
  const monthlyEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-MON-${Date.now().toString(36)}`,
      name: 'Smoke Monthly Accrual',
      organizationId: hrOrg.id,
      status: 'ACTIVE',
      hireDate: '2026-01-01',
      baseSalary: 1200,
    },
  });
  const sickAccrue3 = await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 3,
      employeeId: monthlyEmployee.id,
    },
  });
  const sickBalancesAfter3 = await req(
    `/leave-balances?employeeId=${encodeURIComponent(monthlyEmployee.id)}&year=2026&leaveType=SICK`,
    { token },
  );
  const sickBalance3 = (
    Array.isArray(sickBalancesAfter3) ? sickBalancesAfter3 : []
  ).find((row) => row.leaveType === 'SICK');
  results.push({
    step: 'leave-balance-monthly-accrue-m3',
    ok:
      sickAccrue3.updated >= 1 &&
      Number(sickBalance3?.grantedDays) === 12 &&
      Number(sickBalance3?.accruedThroughMonth) === 12,
    updated: sickAccrue3?.updated,
    grantedDays: sickBalance3?.grantedDays,
    accruedThroughMonth: sickBalance3?.accruedThroughMonth,
  });

  const sickAccrue3Again = await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 3,
      employeeId: monthlyEmployee.id,
    },
  });
  results.push({
    step: 'leave-balance-monthly-accrue-idempotent',
    ok: Number(sickAccrue3Again.updated) === 0,
    updated: sickAccrue3Again?.updated,
  });
  await req(`/employees/${monthlyEmployee.id}`, {
    method: 'DELETE',
    token,
  });

  await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 12,
      employeeId: smokeEmployee.id,
    },
  });
  const sickLeaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'SICK',
      startDate: '2026-11-02',
      endDate: '2026-11-09',
      days: 8,
      reason: 'smoke sick for carryover',
    },
  });
  await req(`/leave-requests/${sickLeaveDraft.id}/submit`, {
    method: 'POST',
    token,
  });
  await approveDocument(token, 'LEAVE_REQUEST', sickLeaveDraft.id);
  const sickBalancesUsed = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=SICK`,
    { token },
  );
  const sickBalanceUsed = (
    Array.isArray(sickBalancesUsed) ? sickBalancesUsed : []
  ).find((row) => row.leaveType === 'SICK');
  results.push({
    step: 'leave-balance-sick-used-for-carryover',
    ok:
      Number(sickBalanceUsed?.grantedDays) === 12 &&
      Number(sickBalanceUsed?.usedDays) === 8 &&
      Number(sickBalanceUsed?.remainingDays) === 4,
    grantedDays: sickBalanceUsed?.grantedDays,
    usedDays: sickBalanceUsed?.usedDays,
    remainingDays: sickBalanceUsed?.remainingDays,
  });

  const sickCarryover = await req('/leave-balances/carryover', {
    method: 'POST',
    token,
    body: {
      fromYear: 2026,
      employeeId: smokeEmployee.id,
    },
  });
  const sickBalances2027 = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2027&leaveType=SICK`,
    { token },
  );
  const sickBalance2027 = (
    Array.isArray(sickBalances2027) ? sickBalances2027 : []
  ).find((row) => row.leaveType === 'SICK' && row.year === 2027);
  results.push({
    step: 'leave-balance-year-end-carryover',
    ok:
      sickCarryover.fromYear === 2026 &&
      sickCarryover.toYear === 2027 &&
      sickCarryover.updated >= 1 &&
      Number(sickBalance2027?.carriedInDays) === 4 &&
      Number(sickBalance2027?.grantedDays) >= 4,
    updated: sickCarryover?.updated,
    carriedInDays: sickBalance2027?.carriedInDays,
    grantedDays: sickBalance2027?.grantedDays,
  });

  const leaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'UNPAID',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      days: 2,
      reason: 'smoke unpaid leave',
    },
  });
  await req(`/leave-requests/${leaveDraft.id}/submit`, { method: 'POST', token });
  await approveDocument(token, 'LEAVE_REQUEST', leaveDraft.id);
  const leaveApproved = await req(`/leave-requests/${leaveDraft.id}`, {
    token,
  });
  results.push({
    step: 'approve-unpaid-leave',
    ok:
      leaveApproved.status === 'APPROVED' &&
      leaveApproved.leaveType === 'UNPAID' &&
      Number(leaveApproved.days) === 2,
    status: leaveApproved?.status,
    days: leaveApproved?.days,
  });

  const otDraft = await req('/overtime-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      workDate: '2026-12-05',
      hours: 8,
      reason: 'smoke overtime',
    },
  });
  const otSubmitted = await req(`/overtime-requests/${otDraft.id}/submit`, {
    method: 'POST',
    token,
  });
  const otPending = await findPendingApproval(
    token,
    'OVERTIME_REQUEST',
    otDraft.id,
  );
  results.push({
    step: 'overtime-submit-creates-pending-approval',
    ok:
      otSubmitted.status === 'SUBMITTED' &&
      otPending.status === 'PENDING' &&
      otPending.documentType === 'OVERTIME_REQUEST',
    otStatus: otSubmitted?.status,
    approvalStatus: otPending?.status,
  });
  await approveDocument(token, 'OVERTIME_REQUEST', otDraft.id);
  const otApproved = await req(`/overtime-requests/${otDraft.id}`, { token });
  results.push({
    step: 'approve-overtime',
    ok: otApproved.status === 'APPROVED' && Number(otApproved.hours) === 8,
    status: otApproved?.status,
    hours: otApproved?.hours,
  });

  // Report 60 actual minutes on a firm WO op for smokeEmployee → 1 production hour.
  const prodHoursWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke production hours',
    },
  });
  await submitAndApproveWorkOrder(token, prodHoursWo.id);
  const prodOp =
    (prodHoursWo.operations ?? []).find((op) => op.sequence === 10) ??
    (prodHoursWo.operations ?? [])[0];
  const afterProdOp = await req(
    `/work-orders/${prodHoursWo.id}/operations/${prodOp.id}/complete`,
    {
      method: 'POST',
      token,
      body: {
        actualMinutes: 60,
        employeeId: smokeEmployee.id,
      },
    },
  );
  const prodDoneOp = (afterProdOp.operations ?? []).find(
    (op) => op.id === prodOp.id,
  );
  results.push({
    step: 'work-order-operation-with-employee',
    ok:
      prodDoneOp?.status === 'DONE' &&
      Number(prodDoneOp?.actualMinutes) === 60 &&
      prodDoneOp?.employeeId === smokeEmployee.id,
    actualMinutes: prodDoneOp?.actualMinutes,
    employeeId: prodDoneOp?.employeeId,
  });

  const payrollGlMapping = await req('/payroll-gl-mapping', { token });
  results.push({
    step: 'payroll-gl-mapping-defaults',
    ok:
      payrollGlMapping.expenseAccountCode === '6602' &&
      payrollGlMapping.wagesPayableAccountCode === '2211' &&
      payrollGlMapping.socialPayableAccountCode === '2241',
    expense: payrollGlMapping?.expenseAccountCode,
    wages: payrollGlMapping?.wagesPayableAccountCode,
    social: payrollGlMapping?.socialPayableAccountCode,
  });
  const savedPayrollGlMapping = await req('/payroll-gl-mapping', {
    method: 'PUT',
    token,
    body: {
      expenseAccountId: payrollGlMapping.expenseAccountId,
      wagesPayableAccountId: payrollGlMapping.wagesPayableAccountId,
      socialPayableAccountId: payrollGlMapping.socialPayableAccountId,
    },
  });
  results.push({
    step: 'payroll-gl-mapping-save-idempotent',
    ok:
      savedPayrollGlMapping.expenseAccountId ===
        payrollGlMapping.expenseAccountId &&
      savedPayrollGlMapping.wagesPayableAccountId ===
        payrollGlMapping.wagesPayableAccountId &&
      savedPayrollGlMapping.socialPayableAccountId ===
        payrollGlMapping.socialPayableAccountId,
  });

  // December has 31 calendar days, so 2 unpaid days deduct 2175/31*2.
  const expectedUnpaidDeduction =
    Math.round((2175 / 31) * 2 * 10000) / 10000;
  const expectedPayrollGross =
    Math.round(
      (2175 + 150 + 12.5 + 10 + 1.25 - expectedUnpaidDeduction) * 10000,
    ) / 10000;
  // SI/HF on base 2175: emp 8%/7% = 174/152.25; er 16%/7% = 348/152.25
  const expectedProductionHours = 1;
  const expectedProductionPay = 12.5;
  const expectedPieceQuantity = 1;
  const expectedPiecePay = 10;
  const expectedCommissionPay = 1.25;
  const expectedEmployeeSi = 174;
  const expectedEmployeeHf = 152.25;
  const expectedEmployerSi = 348;
  const expectedEmployerHf = 152.25;
  const expectedPayrollNet =
    Math.round((expectedPayrollGross - 174 - 152.25) * 10000) / 10000;
  const expectedEmployerContribution =
    expectedEmployerSi + expectedEmployerHf;
  const expectedPayrollExpense =
    expectedPayrollGross + expectedEmployerContribution;
  const expectedSocialPayable =
    expectedEmployeeSi +
    expectedEmployeeHf +
    expectedEmployerContribution;
  const payrollRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2026, month: 12 },
  });
  const payrollLine = (payrollRun.lines ?? []).find(
    (line) => line.employeeId === smokeEmployee.id,
  );
  results.push({
    step: 'create-payroll-run',
    ok:
      payrollRun.status === 'DRAFT' &&
      payrollRun.year === 2026 &&
      payrollRun.month === 12 &&
      Boolean(payrollLine) &&
      Number(payrollLine.baseSalary) === 2175 &&
      Number(payrollLine.overtimeHours) === 8 &&
      Number(payrollLine.overtimePay) === 150 &&
      Number(payrollLine.unpaidLeaveDays) === 2 &&
      Math.abs(
        Number(payrollLine.unpaidLeaveDeduction) -
          expectedUnpaidDeduction,
      ) < 0.0001 &&
      Number(payrollLine.productionHours) === expectedProductionHours &&
      Math.abs(Number(payrollLine.productionPay) - expectedProductionPay) <
        0.0001 &&
      Number(payrollLine.pieceQuantity) === expectedPieceQuantity &&
      Math.abs(Number(payrollLine.piecePay) - expectedPiecePay) < 0.0001 &&
      Math.abs(Number(payrollLine.commissionPay) - expectedCommissionPay) <
        0.0001 &&
      Math.abs(Number(payrollLine.grossPay) - expectedPayrollGross) < 0.0001 &&
      Math.abs(Number(payrollLine.employeeSi) - expectedEmployeeSi) < 0.0001 &&
      Math.abs(Number(payrollLine.employeeHf) - expectedEmployeeHf) < 0.0001 &&
      Math.abs(Number(payrollLine.employerSi) - expectedEmployerSi) < 0.0001 &&
      Math.abs(Number(payrollLine.employerHf) - expectedEmployerHf) < 0.0001 &&
      Math.abs(Number(payrollLine.netPay) - expectedPayrollNet) < 0.0001 &&
      Math.abs(Number(payrollRun.netPay) - expectedPayrollNet) < 0.0001 &&
      Math.abs(
        Number(payrollRun.employerContribution) - expectedEmployerContribution,
      ) < 0.0001,
    status: payrollRun?.status,
    overtimePay: payrollLine?.overtimePay,
    unpaidLeaveDeduction: payrollLine?.unpaidLeaveDeduction,
    productionHours: payrollLine?.productionHours,
    productionPay: payrollLine?.productionPay,
    pieceQuantity: payrollLine?.pieceQuantity,
    piecePay: payrollLine?.piecePay,
    commissionPay: payrollLine?.commissionPay,
    grossPay: payrollLine?.grossPay,
    employeeSi: payrollLine?.employeeSi,
    employeeHf: payrollLine?.employeeHf,
    netPay: payrollLine?.netPay,
  });

  const postedPayroll = await req(`/payroll-runs/${payrollRun.id}/post`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'post-payroll-run',
    ok: postedPayroll.status === 'POSTED' && Boolean(postedPayroll.postedAt),
    status: postedPayroll?.status,
  });

  const payrollJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run&sourceId=${encodeURIComponent(payrollRun.id)}`,
    { token },
  );
  const payrollJournal = payrollJournals.items.find(
    (row) => row.sourceType === 'payroll_run' && row.sourceId === payrollRun.id,
  );
  const payrollJournalDebit = (payrollJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const payrollJournalCredit = (payrollJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  const payrollAccounts = await req('/gl/accounts', { token });
  const wageExpense = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '6602',
  );
  const wagesPayable = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '2211',
  );
  const socialPayable = (
    Array.isArray(payrollAccounts) ? payrollAccounts : []
  ).find((row) => row.code === '2241');
  const hasExpenseDebit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wageExpense?.id &&
      Math.abs(Number(line.debit) - expectedPayrollExpense) < 0.0001,
  );
  const hasPayableCredit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.credit) - expectedPayrollNet) < 0.0001,
  );
  const hasSocialCredit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === socialPayable?.id &&
      Math.abs(Number(line.credit) - expectedSocialPayable) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-post',
    ok:
      Boolean(payrollJournal) &&
      payrollJournal.status === 'POSTED' &&
      payrollJournal.entryDate === '2026-12-31' &&
      Math.abs(payrollJournalDebit - payrollJournalCredit) < 0.0001 &&
      Math.abs(payrollJournalDebit - expectedPayrollExpense) < 0.0001 &&
      hasExpenseDebit &&
      hasPayableCredit &&
      hasSocialCredit,
    number: payrollJournal?.number,
    entryDate: payrollJournal?.entryDate,
    debit: payrollJournalDebit,
    credit: payrollJournalCredit,
  });

  const partialPayoutAmount =
    Math.round((expectedPayrollNet / 2) * 10000) / 10000;
  const remainderPayoutAmount =
    Math.round((expectedPayrollNet - partialPayoutAmount) * 10000) / 10000;
  const partialPayroll = await req(`/payroll-runs/${payrollRun.id}/payout`, {
    method: 'POST',
    token,
    body: {
      amount: partialPayoutAmount,
      bankAccountId: bankAccount.id,
      entryDate: '2026-12-31',
    },
  });
  results.push({
    step: 'payout-payroll-run-partial',
    ok:
      partialPayroll.status === 'PARTIALLY_PAID' &&
      Math.abs(Number(partialPayroll.paidAmount) - partialPayoutAmount) <
        0.0001 &&
      Math.abs(Number(partialPayroll.openAmount) - remainderPayoutAmount) <
        0.0001 &&
      partialPayroll.bankAccountId === bankAccount.id &&
      Boolean(partialPayroll.paidAt),
    status: partialPayroll?.status,
    paidAmount: partialPayroll?.paidAmount,
    openAmount: partialPayroll?.openAmount,
    bankAccountId: partialPayroll?.bankAccountId,
  });

  const partialPayoutSourceId = `${payrollRun.id}#1`;
  const partialPayoutJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run_payout&sourceId=${encodeURIComponent(partialPayoutSourceId)}`,
    { token },
  );
  const partialPayoutJournal = partialPayoutJournals.items.find(
    (row) =>
      row.sourceType === 'payroll_run_payout' &&
      row.sourceId === partialPayoutSourceId,
  );
  const cashBank = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '1001',
  );
  const bankGlId = bankAccount.glAccountId || cashBank?.id;
  const partialPayoutDebit = (partialPayoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const hasPartialPayableDebit = (partialPayoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.debit) - partialPayoutAmount) < 0.0001,
  );
  const hasPartialBankCredit = (partialPayoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === bankGlId &&
      Math.abs(Number(line.credit) - partialPayoutAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-partial-payout',
    ok:
      Boolean(partialPayoutJournal) &&
      partialPayoutJournal.status === 'POSTED' &&
      partialPayoutJournal.entryDate === '2026-12-31' &&
      Math.abs(partialPayoutDebit - partialPayoutAmount) < 0.0001 &&
      hasPartialPayableDebit &&
      hasPartialBankCredit,
    number: partialPayoutJournal?.number,
    sourceId: partialPayoutJournal?.sourceId,
    debit: partialPayoutDebit,
  });

  const paidPayroll = await req(`/payroll-runs/${payrollRun.id}/payout`, {
    method: 'POST',
    token,
    body: { entryDate: '2026-12-31' },
  });
  results.push({
    step: 'payout-payroll-run-remainder',
    ok:
      paidPayroll.status === 'PAID' &&
      Math.abs(Number(paidPayroll.paidAmount) - expectedPayrollNet) < 0.0001 &&
      Math.abs(Number(paidPayroll.openAmount)) < 0.0001 &&
      Boolean(paidPayroll.paidAt),
    status: paidPayroll?.status,
    paidAmount: paidPayroll?.paidAmount,
    openAmount: paidPayroll?.openAmount,
  });

  const finalPayoutSourceId = `${payrollRun.id}#2`;
  const payoutJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run_payout&sourceId=${encodeURIComponent(finalPayoutSourceId)}`,
    { token },
  );
  const payoutJournal = payoutJournals.items.find(
    (row) =>
      row.sourceType === 'payroll_run_payout' &&
      row.sourceId === finalPayoutSourceId,
  );
  const payoutDebit = (payoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const payoutCredit = (payoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  const hasPayableDebit = (payoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.debit) - remainderPayoutAmount) < 0.0001,
  );
  const hasCashCredit = (payoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cashBank?.id &&
      Math.abs(Number(line.credit) - remainderPayoutAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-payout',
    ok:
      Boolean(payoutJournal) &&
      payoutJournal.status === 'POSTED' &&
      payoutJournal.entryDate === '2026-12-31' &&
      Math.abs(payoutDebit - payoutCredit) < 0.0001 &&
      Math.abs(payoutDebit - remainderPayoutAmount) < 0.0001 &&
      hasPayableDebit &&
      hasCashCredit,
    number: payoutJournal?.number,
    entryDate: payoutJournal?.entryDate,
    debit: payoutDebit,
    credit: payoutCredit,
  });

  let duplicatePayoutBlocked = false;
  try {
    await req(`/payroll-runs/${payrollRun.id}/payout`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    duplicatePayoutBlocked = error.status === 400;
  }
  results.push({
    step: 'payout-payroll-run-twice-blocked',
    ok: duplicatePayoutBlocked,
  });

  const expenseAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '6401',
  );
  const monthEndMonth = periodMonth === 1 ? 2 : periodMonth - 1;
  const monthEndYear = periodYear;
  const monthEndMm = String(monthEndMonth).padStart(2, '0');
  const monthEndEntryDate = `${monthEndYear}-${monthEndMm}-15`;
  const monthEndPeriods = await req('/accounting-periods/ensure-year', {
    method: 'POST',
    token,
    body: { year: monthEndYear },
  });
  const monthEndPeriod = (Array.isArray(monthEndPeriods) ? monthEndPeriods : []).find(
    (row) => row.year === monthEndYear && row.month === monthEndMonth,
  );
  if (monthEndPeriod?.status === 'CLOSED') {
    await req(`/accounting-periods/${monthEndPeriod.id}/reopen`, {
      method: 'POST',
      token,
    });
  }
  const monthEndExpenseDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke month-end expense',
      entryDate: monthEndEntryDate,
      lines: [
        { accountId: expenseAccount.id, debit: 7 },
        { accountId: cashAccount.id, credit: 7 },
      ],
    },
  });
  await submitAndApproveGlJournal(token, monthEndExpenseDraft.id);
  const monthEndClose = await req('/gl/month-end-close', {
    method: 'POST',
    token,
    body: { year: monthEndYear, month: monthEndMonth },
  });
  const monthEndCloseAgain = await req('/gl/month-end-close', {
    method: 'POST',
    token,
    body: { year: monthEndYear, month: monthEndMonth },
  });
  const periodsAfterMonthEnd = await req(
    `/accounting-periods?year=${monthEndYear}`,
    { token },
  );
  const periodAfterMonthEnd = (
    Array.isArray(periodsAfterMonthEnd) ? periodsAfterMonthEnd : []
  ).find((row) => row.month === monthEndMonth);
  results.push({
    step: 'gl-month-end-pl-close',
    ok:
      monthEndClose.status === 'POSTED' &&
      monthEndClose.sourceType === 'month_end_pl_close' &&
      monthEndClose.sourceId === `${monthEndYear}-${monthEndMm}` &&
      monthEndCloseAgain.id === monthEndClose.id &&
      periodAfterMonthEnd?.status === 'OPEN',
    number: monthEndClose?.number,
    entryDate: monthEndClose?.entryDate,
    periodStatus: periodAfterMonthEnd?.status,
  });
  const softClosedAfterMonthEnd = await req(
    `/accounting-periods/${periodAfterMonthEnd.id}/close`,
    { method: 'POST', token },
  );
  let postAfterMonthEndSoftCloseBlocked = false;
  try {
    const blockedDraft = await req('/gl/journals', {
      method: 'POST',
      token,
      body: {
        memo: 'smoke after month-end soft close',
        entryDate: monthEndEntryDate,
        lines: [
          { accountId: cashAccount.id, debit: 1 },
          { accountId: arAccount.id, credit: 1 },
        ],
      },
    });
    await req(`/gl/journals/${blockedDraft.id}/submit`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    postAfterMonthEndSoftCloseBlocked = error.status === 400;
  }
  await req(`/accounting-periods/${periodAfterMonthEnd.id}/reopen`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'month-end-then-soft-close-blocks-post',
    ok:
      softClosedAfterMonthEnd.status === 'CLOSED' &&
      postAfterMonthEndSoftCloseBlocked,
    periodStatus: softClosedAfterMonthEnd?.status,
  });

  const yearEndClose = await req('/gl/year-end-close', {
    method: 'POST',
    token,
    body: { year: 2026 },
  });
  const yearEndCloseAgain = await req('/gl/year-end-close', {
    method: 'POST',
    token,
    body: { year: 2026 },
  });
  const balancesAfterYearEnd = await req(
    '/gl/account-balances?asOf=2026-12-31',
    { token },
  );
  const balRows = Array.isArray(balancesAfterYearEnd)
    ? balancesAfterYearEnd
    : [];
  const plResidual = balRows
    .filter((row) => row.type === 'REVENUE' || row.type === 'EXPENSE')
    .reduce((sum, row) => sum + Math.abs(Number(row.balance)), 0);
  const currentYearProfit = balRows.find((row) => row.code === '3103');
  const retainedEarnings = balRows.find((row) => row.code === '3104');
  results.push({
    step: 'gl-year-end-pl-close',
    ok:
      yearEndClose.status === 'POSTED' &&
      yearEndClose.sourceType === 'year_end_to_retained' &&
      yearEndClose.sourceId === '2026' &&
      yearEndClose.entryDate === '2026-12-31' &&
      yearEndCloseAgain.id === yearEndClose.id &&
      plResidual < 0.0001 &&
      Boolean(currentYearProfit) &&
      Math.abs(Number(currentYearProfit.balance)) < 0.0001 &&
      Boolean(retainedEarnings) &&
      Math.abs(Number(retainedEarnings.balance)) > 0.0001,
    number: yearEndClose?.number,
    plResidual,
    currentYearProfitBalance: currentYearProfit?.balance,
    retainedBalance: retainedEarnings?.balance,
  });

  const cashFlow = await req(
    '/gl/cash-flow?from=2026-01-01&to=2026-12-31',
    { token },
  );
  const operating = (cashFlow.sections ?? []).find(
    (row) => row.section === 'operating',
  );
  results.push({
    step: 'gl-cash-flow-statement',
    ok:
      cashFlow.from === '2026-01-01' &&
      cashFlow.to === '2026-12-31' &&
      (cashFlow.method === 'direct' || cashFlow.method == null) &&
      Boolean(operating) &&
      Number.isFinite(Number(cashFlow.openingCash)) &&
      Number.isFinite(Number(cashFlow.closingCash)) &&
      Math.abs(
        Number(cashFlow.netChange) -
          (cashFlow.sections ?? []).reduce(
            (sum, row) => sum + Number(row.net),
            0,
          ),
      ) < 0.0001,
    openingCash: cashFlow?.openingCash,
    closingCash: cashFlow?.closingCash,
    operatingNet: operating?.net,
    netChange: cashFlow?.netChange,
  });

  const cashFlowIndirect = await req(
    '/gl/cash-flow?from=2026-01-01&to=2026-12-31&method=indirect',
    { token },
  );
  const indirectOperating = (cashFlowIndirect.sections ?? []).find(
    (row) => row.section === 'operating',
  );
  const adjSum = (cashFlowIndirect.operatingAdjustments ?? []).reduce(
    (sum, row) => sum + Number(row.amount),
    0,
  );
  results.push({
    step: 'gl-cash-flow-indirect',
    ok:
      cashFlowIndirect.method === 'indirect' &&
      Array.isArray(cashFlowIndirect.operatingAdjustments) &&
      cashFlowIndirect.operatingAdjustments.some(
        (row) => row.key === 'netIncome',
      ) &&
      Boolean(indirectOperating) &&
      Math.abs(Number(indirectOperating.net) - adjSum) < 0.0001 &&
      Math.abs(
        Number(cashFlowIndirect.netChange) -
          (cashFlowIndirect.sections ?? []).reduce(
            (sum, row) => sum + Number(row.net),
            0,
          ),
      ) < 0.0001,
    operatingNet: indirectOperating?.net,
    adjCount: cashFlowIndirect.operatingAdjustments?.length,
    netChange: cashFlowIndirect?.netChange,
  });

  const cashFlowMappings = await req('/gl/cash-flow-mappings', { token });
  const mapping1122 = (cashFlowMappings ?? []).find(
    (row) => row.accountCode === '1122',
  );
  results.push({
    step: 'gl-cash-flow-mappings-seed',
    ok:
      Array.isArray(cashFlowMappings) &&
      cashFlowMappings.length > 0 &&
      Boolean(mapping1122) &&
      mapping1122.section === 'operating' &&
      mapping1122.wcRole === 'asset' &&
      mapping1122.isSystem === true,
    count: cashFlowMappings?.length,
    mapping1122Section: mapping1122?.section,
    mapping1122WcRole: mapping1122?.wcRole,
  });

  const tenantCurrent = await req('/tenants/current', { token });
  results.push({
    step: 'tenant-base-currency',
    ok: tenantCurrent?.baseCurrency === 'CNY',
    baseCurrency: tenantCurrent?.baseCurrency,
  });

  // Doc FX lite: USD invoice at rate 7 → GL posts base amounts (doc×rate).
  const fxCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `CUST-FX-${Date.now()}`,
      name: 'Smoke FX Invoice',
      creditLimit: 1000,
    },
  });
  const fxSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: fxCustomer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      quantity: 1,
      reason: 'smoke fx invoice stock',
    },
  });
  const fxSoApproved = await submitAndApproveSalesOrder(
    token,
    fxSo.id,
    warehouse.id,
  );
  await req(`/sales-orders/${fxSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: fxSoApproved.lines[0].id, quantity: 1 }],
    },
  });
  let fxRateRequiredBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: fxSo.id, currency: 'USD' },
    });
  } catch (error) {
    fxRateRequiredBlocked = error.status === 400;
  }
  results.push({
    step: 'fx-invoice-rate-required',
    ok: fxRateRequiredBlocked,
  });
  const fxInvoice = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: {
      salesOrderId: fxSo.id,
      currency: 'USD',
      exchangeRate: 7,
    },
  });
  const fxIssued = await submitAndApproveSalesInvoice(token, fxInvoice.id);
  const fxJournals = await reqPaged(
    `/gl/journals?sourceType=sales_invoice&sourceId=${encodeURIComponent(fxInvoice.id)}`,
    { token },
  );
  const fxJournal = fxJournals.items.find(
    (row) => row.sourceType === 'sales_invoice' && row.sourceId === fxInvoice.id,
  );
  const fxJournalDebit = (fxJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  // The SO is priced in base CNY 10; a USD invoice at 7 is USD 1.4286 and the
  // posted base amount is round4(1.4286 × 7) = 10.0002.
  const fxDocTotal = Math.round((10 / 7) * 10000) / 10000;
  const fxBaseTotal = Math.round(fxDocTotal * 7 * 10000) / 10000;
  results.push({
    step: 'fx-sales-invoice-to-base-gl',
    ok:
      fxIssued.currency === 'USD' &&
      Math.abs(Number(fxIssued.exchangeRate) - 7) < 1e-8 &&
      Math.abs(Number(fxIssued.totalAmount) - fxDocTotal) < 0.0001 &&
      Boolean(fxJournal) &&
      Math.abs(fxJournalDebit - fxBaseTotal) < 0.0001,
    currency: fxIssued.currency,
    exchangeRate: fxIssued.exchangeRate,
    docTotal: fxIssued.totalAmount,
    glDebit: fxJournalDebit,
  });

  // 1B: month-end FX revaluation — open USD 1.4286 @7 → closing @8.
  const fxExposurePreview = await req(
    `/gl/fx-exposure?asOf=2026-12-31&rates=${encodeURIComponent(
      JSON.stringify([{ currency: 'USD', rate: 8 }]),
    )}`,
    { token },
  );
  const fxUsdLine = (fxExposurePreview.ar?.lines ?? []).find(
    (row) => row.currency === 'USD',
  );
  results.push({
    step: 'fx-exposure-preview',
    ok:
      fxExposurePreview.baseCurrency === 'CNY' &&
      Boolean(fxUsdLine) &&
      Math.abs(Number(fxUsdLine.openDocAmount) - fxDocTotal) < 0.0001 &&
      Math.abs(Number(fxUsdLine.atInvoiceRateBase) - fxBaseTotal) < 0.0001 &&
      Math.abs(
        Number(fxUsdLine.atClosingRateBase) - fxDocTotal * 8,
      ) < 0.0001 &&
      Math.abs(
        Number(fxExposurePreview.ar.delta) - fxDocTotal,
      ) < 0.0001,
    openDoc: fxUsdLine?.openDocAmount,
    atInvoice: fxUsdLine?.atInvoiceRateBase,
    atClosing: fxUsdLine?.atClosingRateBase,
    arDelta: fxExposurePreview.ar?.delta,
  });

  const fxAccounts = await req('/gl/accounts', { token });
  const fxAcctByCode = new Map(
    (Array.isArray(fxAccounts) ? fxAccounts : fxAccounts?.items ?? []).map(
      (row) => [row.code, row.id],
    ),
  );
  const fxArAccountId = fxAcctByCode.get('1122');
  const fxPlAccountId = fxAcctByCode.get('6603');
  const fxRevalJournal = await req('/gl/fx-revaluation', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 12,
      rates: [{ currency: 'USD', rate: 8 }],
    },
  });
  const fxRevalDebit1122 = (fxRevalJournal.lines ?? [])
    .filter((line) => line.accountId === fxArAccountId)
    .reduce((sum, line) => sum + Number(line.debit), 0);
  const fxRevalCredit6603 = (fxRevalJournal.lines ?? [])
    .filter((line) => line.accountId === fxPlAccountId)
    .reduce((sum, line) => sum + Number(line.credit), 0);
  results.push({
    step: 'fx-revaluation-post',
    ok:
      fxRevalJournal.status === 'POSTED' &&
      fxRevalJournal.sourceType === 'fx_revaluation' &&
      fxRevalJournal.entryDate === '2026-12-31' &&
      Boolean(fxArAccountId) &&
      Boolean(fxPlAccountId) &&
      Math.abs(fxRevalDebit1122 - fxDocTotal) < 0.0001 &&
      Math.abs(fxRevalCredit6603 - fxDocTotal) < 0.0001,
    number: fxRevalJournal?.number,
    debit1122: fxRevalDebit1122,
    credit6603: fxRevalCredit6603,
  });

  // Foreign cash account: dual-currency lines + balances + FX exposure cash segment.
  const usdCashAccount = await req('/gl/accounts', {
    method: 'POST',
    token,
    body: {
      code: `1002-USD-${Date.now().toString(36)}`,
      name: 'Smoke USD Cash',
      type: 'ASSET',
      currency: 'USD',
    },
  });
  const revenueForForeignCash = (await req('/gl/accounts', { token })).find(
    (row) => row.code === '6001',
  );
  const foreignCashJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      entryDate: '2026-11-15',
      memo: 'smoke foreign cash',
      lines: [
        {
          accountId: usdCashAccount.id,
          foreignDebit: 10,
          exchangeRate: 7,
        },
        {
          accountId: revenueForForeignCash.id,
          credit: 70,
        },
      ],
    },
  });
  await submitAndApproveGlJournal(token, foreignCashJournalDraft.id);
  const balancesForeignCash = await req(
    '/gl/account-balances?asOf=2026-11-15',
    { token },
  );
  const usdCashBal = (Array.isArray(balancesForeignCash)
    ? balancesForeignCash
    : []
  ).find((row) => row.accountId === usdCashAccount.id);
  results.push({
    step: 'foreign-cash-line-balance',
    ok:
      usdCashAccount.currency === 'USD' &&
      Boolean(usdCashBal) &&
      usdCashBal.currency === 'USD' &&
      Math.abs(Number(usdCashBal.balance) - 70) < 0.0001 &&
      Math.abs(Number(usdCashBal.foreignBalance) - 10) < 0.0001,
    balance: usdCashBal?.balance,
    foreignBalance: usdCashBal?.foreignBalance,
  });

  const fxExposureWithCash = await req(
    '/gl/fx-exposure?asOf=2026-11-15&rates=' +
      encodeURIComponent(JSON.stringify([{ currency: 'USD', rate: 8 }])),
    { token },
  );
  const cashExposureLine = (fxExposureWithCash.cash?.lines ?? []).find(
    (row) => row.accountId === usdCashAccount.id,
  );
  results.push({
    step: 'foreign-cash-fx-exposure',
    ok:
      Boolean(cashExposureLine) &&
      Math.abs(Number(cashExposureLine.foreignBalance) - 10) < 0.0001 &&
      Math.abs(Number(cashExposureLine.baseBalance) - 70) < 0.0001 &&
      Math.abs(Number(cashExposureLine.delta) - 10) < 0.0001,
    delta: cashExposureLine?.delta,
  });

  let cancelApprovedLeaveAfterPayrollBlocked = false;
  try {
    await req(`/leave-requests/${leaveDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelApprovedLeaveAfterPayrollBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-approved-leave-after-payroll-blocked',
    ok: cancelApprovedLeaveAfterPayrollBlocked,
  });

  let cancelApprovedOtAfterPayrollBlocked = false;
  try {
    await req(`/overtime-requests/${otDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelApprovedOtAfterPayrollBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-approved-overtime-after-payroll-blocked',
    ok: cancelApprovedOtAfterPayrollBlocked,
  });

  await req(`/employees/${smokeEmployee.id}`, { method: 'DELETE', token });
  const deletedEmployees = await req('/employees?deletedOnly=true', { token });
  const deletedEmp = (Array.isArray(deletedEmployees) ? deletedEmployees : []).find(
    (row) => row.id === smokeEmployee.id,
  );
  results.push({
    step: 'soft-delete-employee',
    ok: Boolean(deletedEmp) && deletedEmp.userId == null,
    userId: deletedEmp?.userId,
  });

  const reuseUserEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-REUSE-${Date.now().toString(36)}`,
      name: 'Smoke Employee Reuse User',
      organizationId: hrOrg.id,
      userId: meForHr.id,
      status: 'ACTIVE',
    },
  });
  results.push({
    step: 'soft-delete-employee-releases-userId',
    ok: reuseUserEmployee.userId === meForHr.id,
    userId: reuseUserEmployee?.userId,
  });
  await req(`/employees/${reuseUserEmployee.id}`, { method: 'DELETE', token });

  const restoredEmployee = await req(`/employees/${smokeEmployee.id}/restore`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'restore-employee',
    ok:
      restoredEmployee.id === smokeEmployee.id &&
      restoredEmployee.code === smokeEmployee.code &&
      restoredEmployee.userId == null,
    code: restoredEmployee?.code,
  });

  const permissionCatalog = await req('/permissions', { token });
  const permissionKeys = new Set(
    (Array.isArray(permissionCatalog) ? permissionCatalog : []).map(
      (row) => `${row.resource}:${row.action}`,
    ),
  );
  results.push({
    step: 'hr-permissions-seeded',
    ok:
      permissionKeys.has('employee:read') &&
      permissionKeys.has('employee:create') &&
      permissionKeys.has('attendance_record:read') &&
      permissionKeys.has('attendance_record:create') &&
      permissionKeys.has('leave_request:read') &&
      permissionKeys.has('leave_request:create') &&
      permissionKeys.has('leave_policy:read') &&
      permissionKeys.has('leave_policy:create') &&
      permissionKeys.has('leave_balance:read') &&
      permissionKeys.has('overtime_request:read') &&
      permissionKeys.has('overtime_request:create') &&
      permissionKeys.has('payroll_run:read') &&
      permissionKeys.has('payroll_run:create'),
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
    await submitAndApproveSalesOrder(token, so2.id, warehouse.id);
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
