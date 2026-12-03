import type {
  AdjustStockRequest,
  AssignRolesRequest,
  AuthUserDto,
  CreateCustomerRequest,
  CreateOrganizationRequest,
  CreateUserRequest,
  CreateItemRequest,
  CreatePurchaseOrderRequest,
  CreateRoleRequest,
  CreateSalesOrderRequest,
  CreateVendorRequest,
  CreateWarehouseRequest,
  CustomerDto,
  ItemDto,
  LoginResponse,
  OrganizationDto,
  PageMeta,
  PermissionDto,
  TenantDto,
  UpdateOrganizationRequest,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  RefreshResponse,
  RoleDto,
  SalesOrderDto,
  SetRolePermissionsRequest,
  SetUserPasswordRequest,
  ShipSalesOrderRequest,
  StockLevelDto,
  StockMovementDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateCustomerRequest,
  UpdateItemRequest,
  UpdatePurchaseOrderRequest,
  UpdateSalesOrderRequest,
  UpdateUserRequest,
  UpdateVendorRequest,
  UpdateWarehouseRequest,
  UserDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api/v1';
const AUTH_STORAGE_KEY = 'silky.auth';

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  tenantId: string;
  email: string;
  displayName?: string;
};

let memorySession: AuthSession | null = null;
let refreshInFlight: Promise<AuthSession | null> | null = null;

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function setAuthSession(session: AuthSession | null): void {
  memorySession = session;
  if (typeof window === 'undefined') {
    return;
  }
  if (session) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } else {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }
}

export function getAuthSession(): AuthSession | null {
  return memorySession;
}

export function loadSessionFromStorage(): AuthSession | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
  if (!raw) {
    memorySession = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.accessToken || !parsed?.refreshToken) {
      memorySession = null;
      return null;
    }
    memorySession = parsed;
    return parsed;
  } catch {
    memorySession = null;
    return null;
  }
}

export function clearAuthSession(): void {
  setAuthSession(null);
}

function sessionFromAuthResponse(data: LoginResponse | RefreshResponse): AuthSession {
  return {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tenantId: data.user.tenantId,
    email: data.user.email,
    displayName: data.user.displayName,
  };
}

async function parseError(path: string, response: Response): Promise<ApiError> {
  const text = await response.text();
  let message = `API ${path} failed: ${response.status}`;
  try {
    const json = text ? (JSON.parse(text) as { message?: string | string[] }) : null;
    if (json?.message) {
      message = Array.isArray(json.message) ? json.message.join('; ') : json.message;
    } else if (text) {
      message = text;
    }
  } catch {
    if (text) {
      message = text;
    }
  }
  return new ApiError(response.status, message);
}

async function rawRequest<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');

  if (auth) {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new ApiError(401, '未登录，请先登录');
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!response.ok) {
    throw await parseError(path, response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json()) as { data: T };
  return body.data;
}

async function refreshAccessToken(): Promise<AuthSession | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const current = memorySession ?? loadSessionFromStorage();
    if (!current?.refreshToken) {
      clearAuthSession();
      return null;
    }
    try {
      const data = await rawRequest<RefreshResponse>(
        '/auth/refresh',
        {
          method: 'POST',
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        },
        false,
      );
      const next = sessionFromAuthResponse(data);
      setAuthSession(next);
      return next;
    } catch {
      clearAuthSession();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  auth = true,
): Promise<T> {
  try {
    return await rawRequest<T>(path, init, auth);
  } catch (err) {
    const skipRefresh =
      !auth ||
      path === '/auth/login' ||
      path === '/auth/refresh' ||
      path === '/auth/logout';
    if (skipRefresh || !(err instanceof ApiError) || err.status !== 401) {
      throw err;
    }
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      throw err;
    }
    return rawRequest<T>(path, init, auth);
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  return request<T>(path);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function apiDelete<T = { ok: true }>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' });
}

export type PagedResult<T> = {
  items: T[];
  meta: PageMeta;
};

async function requestPaged<T>(path: string): Promise<PagedResult<T>> {
  const headers = new Headers();
  headers.set('Content-Type', 'application/json');
  const token = memorySession?.accessToken;
  if (!token) {
    throw new ApiError(401, '未登录，请先登录');
  }
  headers.set('Authorization', `Bearer ${token}`);

  const doFetch = async (): Promise<PagedResult<T>> => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw await parseError(path, response);
    }
    const body = (await response.json()) as { data: T[]; meta: PageMeta };
    return {
      items: body.data ?? [],
      meta: body.meta,
    };
  };

  try {
    return await doFetch();
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) {
      throw err;
    }
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      throw err;
    }
    return doFetch();
  }
}

export async function login(
  email: string,
  password: string,
  tenantSlug = 'demo',
): Promise<LoginResponse> {
  const data = await request<LoginResponse>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password, tenantSlug }),
    },
    false,
  );

  setAuthSession(sessionFromAuthResponse(data));
  return data;
}

export async function refreshSession(): Promise<AuthSession | null> {
  return refreshAccessToken();
}

export async function logout(): Promise<void> {
  const current = memorySession ?? loadSessionFromStorage();
  if (current?.refreshToken) {
    try {
      await rawRequest(
        '/auth/logout',
        {
          method: 'POST',
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        },
        false,
      );
    } catch {
      // ignore logout network errors
    }
  }
  clearAuthSession();
}

export async function fetchMe(): Promise<AuthUserDto> {
  return apiGet<AuthUserDto>('/auth/me');
}

export const inventoryApi = {
  listItems: () => apiGet<ItemDto[]>('/items'),
  getItem: (id: string) => apiGet<ItemDto>(`/items/${id}`),
  createItem: (body: CreateItemRequest) => apiPost<ItemDto>('/items', body),
  updateItem: (id: string, body: UpdateItemRequest) =>
    apiPut<ItemDto>(`/items/${id}`, body),
  listWarehouses: () => apiGet<WarehouseDto[]>('/warehouses'),
  getWarehouse: (id: string) => apiGet<WarehouseDto>(`/warehouses/${id}`),
  createWarehouse: (body: CreateWarehouseRequest) =>
    apiPost<WarehouseDto>('/warehouses', body),
  updateWarehouse: (id: string, body: UpdateWarehouseRequest) =>
    apiPut<WarehouseDto>(`/warehouses/${id}`, body),
  listStockLevels: () => apiGet<StockLevelDto[]>('/stock-levels'),
  listMovements: () => apiGet<StockMovementDto[]>('/stock-movements'),
  adjustStock: (body: AdjustStockRequest) =>
    apiPost<StockLevelDto>('/stock-adjustments', body),
  transferStock: (body: TransferStockRequest) =>
    apiPost<TransferStockResult>('/stock-transfers', body),
};

function orderListQuery(params?: {
  page?: number;
  pageSize?: number;
  status?: string;
}): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseApi = {
  listVendors: () => apiGet<VendorDto[]>('/vendors'),
  getVendor: (id: string) => apiGet<VendorDto>(`/vendors/${id}`),
  createVendor: (body: CreateVendorRequest) => apiPost<VendorDto>('/vendors', body),
  updateVendor: (id: string, body: UpdateVendorRequest) =>
    apiPut<VendorDto>(`/vendors/${id}`, body),
  listOrders: (params?: { page?: number; pageSize?: number; status?: string }) =>
    requestPaged<PurchaseOrderDto>(`/purchase-orders${orderListQuery(params)}`),
  createOrder: (body: CreatePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>('/purchase-orders', body),
  updateOrder: (id: string, body: UpdatePurchaseOrderRequest) =>
    apiPut<PurchaseOrderDto>(`/purchase-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/purchase-orders/${id}`),
  submitOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/submit`, {}),
  cancelOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/cancel`, {}),
  receiveOrder: (id: string, body: ReceivePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/receive`, body),
};

export const salesApi = {
  listCustomers: () => apiGet<CustomerDto[]>('/customers'),
  getCustomer: (id: string) => apiGet<CustomerDto>(`/customers/${id}`),
  createCustomer: (body: CreateCustomerRequest) =>
    apiPost<CustomerDto>('/customers', body),
  updateCustomer: (id: string, body: UpdateCustomerRequest) =>
    apiPut<CustomerDto>(`/customers/${id}`, body),
  listOrders: (params?: { page?: number; pageSize?: number; status?: string }) =>
    requestPaged<SalesOrderDto>(`/sales-orders${orderListQuery(params)}`),
  createOrder: (body: CreateSalesOrderRequest) =>
    apiPost<SalesOrderDto>('/sales-orders', body),
  updateOrder: (id: string, body: UpdateSalesOrderRequest) =>
    apiPut<SalesOrderDto>(`/sales-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/sales-orders/${id}`),
  confirmOrder: (id: string) => apiPost<SalesOrderDto>(`/sales-orders/${id}/confirm`, {}),
  cancelOrder: (id: string) => apiPost<SalesOrderDto>(`/sales-orders/${id}/cancel`, {}),
  shipOrder: (id: string, body: ShipSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/ship`, body),
};

export const organizationApi = {
  currentTenant: () => apiGet<TenantDto | null>('/tenants/current'),
  listOrganizations: () => apiGet<OrganizationDto[]>('/organizations'),
  createOrganization: (body: CreateOrganizationRequest) =>
    apiPost<OrganizationDto>('/organizations', body),
  updateOrganization: (id: string, body: UpdateOrganizationRequest) =>
    apiPut<OrganizationDto>(`/organizations/${id}`, body),
  deleteOrganization: (id: string) => apiDelete(`/organizations/${id}`),
};

export const rbacApi = {
  listPermissions: () => apiGet<PermissionDto[]>('/permissions'),
  listRoles: () => apiGet<RoleDto[]>('/roles'),
  createRole: (body: CreateRoleRequest) => apiPost<RoleDto>('/roles', body),
  setRolePermissions: (id: string, body: SetRolePermissionsRequest) =>
    apiPut<RoleDto>(`/roles/${id}/permissions`, body),
};

export const usersApi = {
  listUsers: () => apiGet<UserDto[]>('/users'),
  createUser: (body: CreateUserRequest) => apiPost<UserDto>('/users', body),
  updateUser: (userId: string, body: UpdateUserRequest) =>
    apiPut<UserDto>(`/users/${userId}`, body),
  setPassword: (userId: string, body: SetUserPasswordRequest) =>
    apiPut<UserDto>(`/users/${userId}/password`, body),
  assignRoles: (userId: string, body: AssignRolesRequest) =>
    apiPut<UserDto>(`/users/${userId}/roles`, body),
};
