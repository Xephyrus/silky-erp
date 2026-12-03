const API = 'http://localhost:3333/api/v1';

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

  const permissions = await req('/permissions', { token });
  results.push({
    step: 'admin-list-permissions',
    ok: Array.isArray(permissions) && permissions.length > 0,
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

  const adjusted = await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: { itemId: item.id, warehouseId: warehouse.id, quantity: 5 },
  });
  results.push({
    step: 'stock-adjust-plus',
    ok: Number(adjusted.quantity) === 15,
    quantity: adjusted.quantity,
  });

  const movements = await req('/stock-movements', { token });
  const hasInbound = movements.some(
    (row) => row.itemId === item.id && row.type === 'INBOUND',
  );
  const hasAdjustment = movements.some(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.type === 'ADJUSTMENT',
  );
  results.push({
    step: 'stock-movements-after-receive-adjust',
    ok: Array.isArray(movements) && hasInbound && hasAdjustment,
    hasInbound,
    hasAdjustment,
    count: Array.isArray(movements) ? movements.length : 0,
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
