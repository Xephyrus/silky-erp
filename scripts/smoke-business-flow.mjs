import { createHttp, apiErrorMessage } from './smoke/lib/http.mjs';
import {
  findSlice,
  sumStockAvailable,
  sumStockQty,
  sumStockReserved,
} from './smoke/lib/stock.mjs';
import { createApprovalHelpers } from './smoke/lib/approval.mjs';
import { completeAllWorkOrderOperations as completeAllWorkOrderOperationsRaw } from './smoke/lib/work-order.mjs';
import { splitInclusiveTax } from './smoke/lib/tax.mjs';
import { runFinanceFxSuite } from './smoke/suites/finance-fx.mjs';
import { runCashFlowSuite } from './smoke/suites/cash-flow.mjs';
import { runHrSuite } from './smoke/suites/hr.mjs';
import { runManufacturingSuite } from './smoke/suites/manufacturing.mjs';

const API = process.env.SILKY_API_URL ?? 'http://127.0.0.1:3333/api/v1';
const REQUEST_TIMEOUT_MS = Number(process.env.SMOKE_REQUEST_TIMEOUT_MS ?? 60_000);
const { req, reqPaged } = createHttp(API, REQUEST_TIMEOUT_MS);
const {
  findPendingApproval,
  approveDocument,
  clearPendingApprovals,
  submitAndApprovePurchaseOrder,
  submitAndApproveSalesOrder,
  submitAndApprovePurchaseReturn,
  submitAndApproveSalesReturn,
  submitAndApproveStockTransfer,
  submitAndApproveWorkOrder,
  submitAndApproveGlJournal,
  submitAndApproveSalesInvoice,
  submitAndApprovePurchaseInvoice,
} = createApprovalHelpers({ req, reqPaged });
const completeAllWorkOrderOperations = (token, workOrderId) =>
  completeAllWorkOrderOperationsRaw(req, token, workOrderId);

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

  const { bom } = await runManufacturingSuite({
    req,
    reqPaged,
    results,
    token,
    warehouse,
    vendor,
    customer,
    submitAndApprovePurchaseOrder,
    submitAndApproveSalesOrder,
    submitAndApproveWorkOrder,
    completeAllWorkOrderOperations,
    sumStockQty,
  });

  const { smokeEmployee, hrOrg, meForHr } = await runHrSuite({
    req,
    reqPaged,
    results,
    token,
    bom,
    warehouse,
    bankAccount,
    glAccounts,
    findPendingApproval,
    approveDocument,
    submitAndApproveWorkOrder,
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

  await runCashFlowSuite({
    req,
    results,
    token,
    submitAndApproveGlJournal,
  });

  const tenantCurrent = await req('/tenants/current', { token });
  results.push({
    step: 'tenant-base-currency',
    ok: tenantCurrent?.baseCurrency === 'CNY',
    baseCurrency: tenantCurrent?.baseCurrency,
  });

  await runFinanceFxSuite({
    req,
    reqPaged,
    results,
    token,
    item,
    warehouse,
    submitAndApproveSalesOrder,
    submitAndApproveSalesInvoice,
    submitAndApproveGlJournal,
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
