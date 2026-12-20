import { t as translate } from '@silky/i18n';
import { getClientLocale } from '../features/i18n/locale-store';
import { permissionsFromAccessToken } from './permissions';
import type {
  AdjustStockRequest,
  AssignRolesRequest,
  AuthUserDto,
  AttendanceRecordDto,
  BomDto,
  ListBomsQuery,
  ListBankStatementsQuery,
  ListRoutingsQuery,
  ListWorkCentersQuery,
  CapacityCalendarDto,
  CapacityCalendarQuery,
  CapacityLoadDto,
  CapacityLoadQuery,
  CapacityScheduleDto,
  CapacityScheduleRequest,
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  ScrapWorkOrderRequest,
  CreateAttendanceRecordRequest,
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  ListPunchEventsQuery,
  PunchEventDto,
  CreateBomRequest,
  CreateRoutingRequest,
  CreateWorkCenterChangeoverRuleRequest,
  CreateWorkCenterRequest,
  CreateMrpPurchaseOrderRequest,
  CreateMrpPurchaseOrderResultDto,
  CreateMrpWorkOrderRequest,
  CreateMrpWorkOrderResultDto,
  CreateCustomerRequest,
  CreateEmployeeRequest,
  ClearShiftRosterRequest,
  CreatePunchDeviceRequest,
  CreateWorkShiftRequest,
  ListLeavePoliciesQuery,
  ListPunchDevicesQuery,
  ListShiftRosterQuery,
  ListWorkShiftsQuery,
  PunchDeviceDto,
  PunchDeviceWithTokenDto,
  ShiftRosterEntryDto,
  UpdatePunchDeviceRequest,
  UpsertShiftRosterRequest,
  AccrueLeaveBalancesRequest,
  AccrueLeaveBalancesResult,
  CarryoverLeaveBalancesRequest,
  CarryoverLeaveBalancesResult,
  CreateLeavePolicyRequest,
  CreateLeaveRequestRequest,
  CreateOvertimeRequestRequest,
  CreatePayrollRunRequest,
  PayoutPayrollRunRequest,
  PayrollGlMappingDto,
  UpdatePayrollGlMappingRequest,
  CreatePriceListRequest,
  ListPriceListsQuery,
  CreateWorkOrderRequest,
  CreateOrganizationRequest,
  CreateUserRequest,
  CreateItemRequest,
  CreateStocktakeRequest,
  CreateStockTransferRequest,
  ConvertPurchaseRfqResult,
  CreatePurchaseOrderRequest,
  CreatePurchaseRfqRequest,
  CreateRoleRequest,
  UpdateRoleRequest,
  ConfirmSalesOrderRequest,
  ConfirmSalesReturnRequest,
  CreatePurchaseReturnRequest,
  ConvertSalesQuoteResult,
  CreateSalesOrderPurchaseRequest,
  CreateSalesOrderRequest,
  CreateSalesQuoteRequest,
  CreateSalesReturnRequest,
  AccountingPeriodDto,
  BankAccountDto,
  BankReconCandidateDto,
  BankStatementDto,
  CreateBankAccountRequest,
  CreateBankStatementRequest,
  CreateGlAccountRequest,
  CreateGlJournalRequest,
  EnsureAccountingPeriodsYearRequest,
  ImportBankStatementRequest,
  MatchBankStatementLineRequest,
  ReverseGlJournalRequest,
  MonthEndPlCloseRequest,
  YearEndPlCloseRequest,
  FxRevaluationRequest,
  FxExposureDto,
  CashFlowAccountMappingDto,
  CashFlowStatementDto,
  CreateCashFlowAccountMappingRequest,
  UpdateCashFlowAccountMappingRequest,
  UpdateBankAccountRequest,
  UpdateBankStatementRequest,
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  CreateTaxRateRequest,
  DashboardSummaryDto,
  EmployeeDto,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  LeaveRequestDto,
  ListLeaveBalancesQuery,
  ListLeaveEntitlementsQuery,
  ListLeaveRequestsQuery,
  ListOvertimeRequestsQuery,
  ListPayrollRunsQuery,
  OvertimeRequestDto,
  PayrollRunDto,
  UpdateLeavePolicyRequest,
  UpdateLeaveRequestRequest,
  UpdateOvertimeRequestRequest,
  UpsertLeaveEntitlementRequest,
  FinanceAgingQuery,
  FinanceAgingSummaryDto,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  IssueWorkOrderRequest,
  UnissueWorkOrderRequest,
  ListAttendanceRecordsQuery,
  ListShiftAttendanceReportQuery,
  ListBankAccountsQuery,
  ListCashFlowAccountMappingsQuery,
  GlAccountBalancesQuery,
  ListGlAccountsQuery,
  ListGlJournalsQuery,
  ListTaxRatesQuery,
  ListWorkOrdersQuery,
  ListSubcontractOrdersQuery,
  CreateSubcontractOrderRequest,
  UpdateSubcontractOrderRequest,
  IssueSubcontractOrderRequest,
  UnissueSubcontractOrderRequest,
  ReceiveSubcontractOrderRequest,
  SubcontractOrderDto,
  MrpDemandNetRequirementsDto,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsDto,
  MrpNetRequirementsRequest,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  ListPurchaseReturnsQuery,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  ListSalesQuotesQuery,
  ListSalesReturnsQuery,
  PostPurchaseReturnRequest,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseReturnDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  ReceiveSalesReturnRequest,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
  TaxRateDto,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
  UpdateSalesQuoteRequest,
  UpdateAttendanceRecordRequest,
  UpdateBomRequest,
  UpdateEmployeeRequest,
  UpdateWorkShiftRequest,
  ShiftAttendanceReportRowDto,
  WorkShiftDto,
  UpdateRoutingRequest,
  UpdateTaxRateRequest,
  UpdateWorkCenterChangeoverRuleRequest,
  UpdateWorkCenterRequest,
  UpdateWorkOrderRequest,
  RoutingDto,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
  WorkOrderDto,
  WorkOrderKitStatusDto,
  CreateVendorRequest,
  CreateLotRequest,
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  CustomerDto,
  ListLotsQuery,
  LotDto,
  PriceListDto,
  ResolveSalesPriceDto,
  ResolveSalesPriceRequest,
  ItemDto,
  DecideQualityInspectionRequest,
  ListEmployeesQuery,
  ListMasterQuery,
  ListQualityInspectionsQuery,
  ListSerialNumbersQuery,
  QualityInspectionDto,
  SerialNumberDto,
  ListPurchaseOrdersQuery,
  ListPurchaseRfqsQuery,
  ListSalesOrdersQuery,
  ListReorderSuggestionsQuery,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  ListStocktakesQuery,
  ListStockTransfersQuery,
  ReceiveStockTransferRequest,
  ReorderSuggestionDto,
  LoginResponse,
  OrganizationDto,
  PageMeta,
  PermissionDto,
  TenantDto,
  UpdateOrganizationRequest,
  PurchaseOrderDto,
  PurchaseRfqDto,
  ReceivePurchaseOrderRequest,
  RefreshResponse,
  ListRolesQuery,
  ListUsersQuery,
  RoleDto,
  SalesOrderDto,
  SetRolePermissionsRequest,
  SetUserPasswordRequest,
  ShipSalesOrderRequest,
  UnreceivePurchaseOrderRequest,
  UnshipSalesOrderRequest,
  StockLevelDto,
  StockMovementDto,
  StocktakeDto,
  StockTransferDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateStocktakeRequest,
  UpdateStockTransferRequest,
  UpdateCustomerRequest,
  UpdatePriceListRequest,
  UpdateItemRequest,
  UpdatePurchaseOrderRequest,
  UpdatePurchaseRfqRequest,
  UpdateSalesOrderRequest,
  UpdateUserRequest,
  UpdateVendorRequest,
  UpdateLotRequest,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
  UserDto,
  VendorDto,
  WarehouseBinDto,
  WarehouseDto,
  ApprovalFlowDto,
  ApprovalRequestDto,
  DecideApprovalRequestRequest,
  ListApprovalRequestsQuery,
  UpsertApprovalFlowRequest,
  SubmitSalesOrderRequest,
  SubmitSalesReturnRequest,
} from '@silky/contracts';

/**
 * Resolve the API base for browser clients.
 *
 * - HTTPS pages must not call an HTTP backend directly (mixed content). For
 *   non-local hosted frontends (Netlify), use the same-origin `/api/v1` route
 *   that Netlify proxies to the Aliyun nginx port 80.
 * - Local dev keeps calling the local API on :3333.
 * - An explicit absolute HTTPS API base is still respected.
 */
function resolveApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) {
    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      configured.startsWith('http://')
    ) {
      return '/api/v1';
    }
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
      return '/api/v1';
    }
  }
  return 'http://localhost:3333/api/v1';
}

const API_BASE = resolveApiBase();
export const AUTH_STORAGE_KEY = 'silky.auth';
export const AUTH_SESSION_EVENT = 'silky:auth-session-changed';
const API_READY_MAX_ATTEMPTS = 3;
const API_READY_RETRY_MS = 750;
const API_READY_REQUEST_TIMEOUT_MS = 2_500;
/** Short-lived GET cache: kills StrictMode/parallel-panel duplicate reads. */
const GET_CACHE_TTL_MS = 2_000;

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  tenantId: string;
  email: string;
  displayName?: string;
  /** Role codes from login / refresh /me (UI hints). */
  roles?: string[];
  /** Permission codes (`resource:action`) — drives sidebar + route gate. */
  permissions?: string[];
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

type CachedGet = { value: unknown; expiresAt: number };

const getCache = new Map<string, CachedGet>();
const getInFlight = new Map<string, Promise<unknown>>();
let getCacheVersion = 0;

function invalidateGetCache(): void {
  getCacheVersion += 1;
  getCache.clear();
  getInFlight.clear();
}

function cacheScope(): string {
  const session = memorySession;
  return session ? `${session.tenantId}:${session.email}` : 'anonymous';
}

function notifyAuthSessionCleared(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT));
  }
}

async function cachedGet<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const entry = getCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value as T;
  }
  if (entry) {
    getCache.delete(key);
  }
  const existing = getInFlight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const version = getCacheVersion;
  const promise = loader()
    .then((value) => {
      if (version === getCacheVersion) {
        getCache.set(key, {
          value,
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
        });
      }
      return value;
    })
    .finally(() => {
      if (getInFlight.get(key) === promise) {
        getInFlight.delete(key);
      }
    });
  getInFlight.set(key, promise);
  return promise;
}

export function setAuthSession(session: AuthSession | null): void {
  const previous = memorySession;
  memorySession = session;
  if (
    !session ||
    !previous ||
    previous.tenantId !== session.tenantId ||
    previous.email !== session.email
  ) {
    invalidateGetCache();
  }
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

/** Fill roles/permissions from the access-token payload when storage is stale. */
export function enrichSessionClaims(session: AuthSession): AuthSession {
  if (session.permissions && session.permissions.length > 0) {
    return session;
  }
  const claims = permissionsFromAccessToken(session.accessToken);
  if (!claims) return session;
  return {
    ...session,
    permissions: claims.permissions,
    roles: session.roles?.length ? session.roles : claims.roles,
  };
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
    const enriched = enrichSessionClaims(parsed);
    memorySession = enriched;
    return enriched;
  } catch {
    memorySession = null;
    return null;
  }
}

export function clearAuthSession(): void {
  setAuthSession(null);
  invalidateGetCache();
  notifyAuthSessionCleared();
}

function acceptLanguageHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init);
  headers.set('Accept-Language', getClientLocale());
  return headers;
}

async function waitForApiReady(): Promise<void> {
  for (let attempt = 0; attempt < API_READY_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const requestTimeout = setTimeout(
      () => controller.abort(),
      API_READY_REQUEST_TIMEOUT_MS,
    );

    try {
      const response = await fetch(`${API_BASE}/health/ready`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: acceptLanguageHeaders(),
      });
      if (response.ok) {
        return;
      }
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof DOMException)) {
        throw error;
      }
    } finally {
      clearTimeout(requestTimeout);
    }

    if (attempt < API_READY_MAX_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, API_READY_RETRY_MS));
    }
  }

  throw new ApiError(
    503,
    translate(getClientLocale(), 'errors.apiNotReady'),
  );
}

function sessionFromAuthResponse(data: LoginResponse | RefreshResponse): AuthSession {
  return {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tenantId: data.user.tenantId,
    email: data.user.email,
    displayName: data.user.displayName,
    roles: data.user.roles ?? [],
    permissions: data.user.permissions ?? [],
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
  const headers = acceptLanguageHeaders(init.headers);
  headers.set('Content-Type', 'application/json');

  if (auth) {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new ApiError(
        401,
        translate(getClientLocale(), 'errors.notLoggedIn'),
      );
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

  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    // Any successful write invalidates read caches so the follow-up refresh
    // in the panels never renders stale list data.
    invalidateGetCache();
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

    const performRefresh = async (): Promise<AuthSession | null> => {
      // Another tab may have already rotated the token while we waited for
      // the cross-tab lock. Reuse its session instead of replaying a revoked
      // refresh token (which triggers server-side reuse detection).
      const latest = loadSessionFromStorage();
      if (latest && latest.refreshToken !== current.refreshToken) {
        setAuthSession(latest);
        return latest;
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
        const active = memorySession;
        if (active?.refreshToken !== current.refreshToken) {
          return active;
        }
        const next = sessionFromAuthResponse(data);
        setAuthSession(next);
        return next;
      } catch {
        const active = memorySession;
        if (active?.refreshToken === current.refreshToken) {
          clearAuthSession();
          return null;
        }
        return active;
      }
    };

    const locks =
      typeof navigator !== 'undefined' ? navigator.locks : undefined;
    return locks
      ? locks.request('silky-auth-refresh', performRefresh)
      : performRefresh();
  })().finally(() => {
    refreshInFlight = null;
  });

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
  return cachedGet(`get:${cacheScope()}:${path}`, () => request<T>(path));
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

async function requestPagedUncached<T>(path: string): Promise<PagedResult<T>> {
  const doFetch = async (): Promise<PagedResult<T>> => {
    const token = memorySession?.accessToken;
    if (!token) {
      throw new ApiError(
        401,
        translate(getClientLocale(), 'errors.notLoggedIn'),
      );
    }
    const headers = acceptLanguageHeaders();
    headers.set('Content-Type', 'application/json');
    headers.set('Authorization', `Bearer ${token}`);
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

async function requestPaged<T>(path: string): Promise<PagedResult<T>> {
  return cachedGet(`paged:${cacheScope()}:${path}`, () => requestPagedUncached<T>(path));
}

export async function login(
  email: string,
  password: string,
  tenantSlug = 'demo',
): Promise<LoginResponse> {
  await waitForApiReady();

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
  listItems: (params?: ListMasterQuery) =>
    requestPaged<ItemDto>(`/items${masterListQuery(params)}`),
  getItem: (id: string) => apiGet<ItemDto>(`/items/${id}`),
  createItem: (body: CreateItemRequest) => apiPost<ItemDto>('/items', body),
  updateItem: (id: string, body: UpdateItemRequest) =>
    apiPut<ItemDto>(`/items/${id}`, body),
  deleteItem: (id: string) => apiDelete(`/items/${id}`),
  restoreItem: (id: string) => apiPost<ItemDto>(`/items/${id}/restore`, {}),
  listWarehouses: (params?: ListMasterQuery) =>
    requestPaged<WarehouseDto>(`/warehouses${masterListQuery(params)}`),
  getWarehouse: (id: string) => apiGet<WarehouseDto>(`/warehouses/${id}`),
  createWarehouse: (body: CreateWarehouseRequest) =>
    apiPost<WarehouseDto>('/warehouses', body),
  updateWarehouse: (id: string, body: UpdateWarehouseRequest) =>
    apiPut<WarehouseDto>(`/warehouses/${id}`, body),
  deleteWarehouse: (id: string) => apiDelete(`/warehouses/${id}`),
  restoreWarehouse: (id: string) =>
    apiPost<WarehouseDto>(`/warehouses/${id}/restore`, {}),
  listWarehouseBins: (warehouseId: string) =>
    apiGet<WarehouseBinDto[]>(`/warehouses/${warehouseId}/bins`),
  createWarehouseBin: (warehouseId: string, body: CreateWarehouseBinRequest) =>
    apiPost<WarehouseBinDto>(`/warehouses/${warehouseId}/bins`, body),
  updateWarehouseBin: (
    warehouseId: string,
    binId: string,
    body: UpdateWarehouseBinRequest,
  ) => apiPut<WarehouseBinDto>(`/warehouses/${warehouseId}/bins/${binId}`, body),
  deleteWarehouseBin: (warehouseId: string, binId: string) =>
    apiDelete(`/warehouses/${warehouseId}/bins/${binId}`),
  listLots: (params?: ListLotsQuery) =>
    requestPaged<LotDto>(`/lots${lotsListQuery(params)}`),
  getLot: (id: string) => apiGet<LotDto>(`/lots/${id}`),
  createLot: (body: CreateLotRequest) => apiPost<LotDto>('/lots', body),
  updateLot: (id: string, body: UpdateLotRequest) =>
    apiPut<LotDto>(`/lots/${id}`, body),
  deleteLot: (id: string) => apiDelete(`/lots/${id}`),
  restoreLot: (id: string) => apiPost<LotDto>(`/lots/${id}/restore`, {}),
  listStockLevels: (params?: ListStockLevelsQuery) =>
    requestPaged<StockLevelDto>(`/stock-levels${stockLevelsQuery(params)}`),
  listReorderSuggestions: (params?: ListReorderSuggestionsQuery) =>
    requestPaged<ReorderSuggestionDto>(
      `/stock-reorder-suggestions${reorderSuggestionsQuery(params)}`,
    ),
  listMovements: (params?: ListStockMovementsQuery) =>
    requestPaged<StockMovementDto>(`/stock-movements${movementListQuery(params)}`),
  adjustStock: (body: AdjustStockRequest) =>
    apiPost<StockLevelDto>('/stock-adjustments', body),
  transferStock: (body: TransferStockRequest) =>
    apiPost<TransferStockResult>('/stock-transfers', body),
  listQualityInspections: (params?: ListQualityInspectionsQuery) =>
    requestPaged<QualityInspectionDto>(
      `/quality-inspections${qualityListQuery(params)}`,
    ),
  getQualityInspection: (id: string) =>
    apiGet<QualityInspectionDto>(`/quality-inspections/${id}`),
  passQualityInspection: (
    id: string,
    body: DecideQualityInspectionRequest = {},
  ) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/pass`, body),
  failQualityInspection: (
    id: string,
    body: DecideQualityInspectionRequest = {},
  ) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/fail`, body),
  listSerialNumbers: (params?: ListSerialNumbersQuery) =>
    requestPaged<SerialNumberDto>(
      `/serial-numbers${serialListQuery(params)}`,
    ),
  getSerialNumber: (id: string) =>
    apiGet<SerialNumberDto>(`/serial-numbers/${id}`),
};

function qualityListQuery(params?: ListQualityInspectionsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.sourceType) q.set('sourceType', params.sourceType);
  if (params?.sourceId) q.set('sourceId', params.sourceId);
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function serialListQuery(params?: ListSerialNumbersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.code) q.set('code', params.code);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function stocktakeListQuery(params?: ListStocktakesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const stocktakeApi = {
  list: (params?: ListStocktakesQuery) =>
    requestPaged<StocktakeDto>(`/stocktakes${stocktakeListQuery(params)}`),
  create: (body: CreateStocktakeRequest) => apiPost<StocktakeDto>('/stocktakes', body),
  update: (id: string, body: UpdateStocktakeRequest) =>
    apiPut<StocktakeDto>(`/stocktakes/${id}`, body),
  delete: (id: string) => apiDelete(`/stocktakes/${id}`),
  submit: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/submit`, {}),
  cancel: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/cancel`, {}),
  refreshSystem: (id: string) =>
    apiPost<StocktakeDto>(`/stocktakes/${id}/refresh-system`, {}),
  post: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/post`, {}),
};

function stockTransferListQuery(params?: ListStockTransfersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.fromWarehouseId) q.set('fromWarehouseId', params.fromWarehouseId);
  if (params?.toWarehouseId) q.set('toWarehouseId', params.toWarehouseId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const stockTransferOrderApi = {
  list: (params?: ListStockTransfersQuery) =>
    requestPaged<StockTransferDto>(
      `/stock-transfer-orders${stockTransferListQuery(params)}`,
    ),
  create: (body: CreateStockTransferRequest) =>
    apiPost<StockTransferDto>('/stock-transfer-orders', body),
  update: (id: string, body: UpdateStockTransferRequest) =>
    apiPut<StockTransferDto>(`/stock-transfer-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/stock-transfer-orders/${id}`),
  submit: (id: string) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/submit`, {}),
  issue: (id: string) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/issue`, {}),
  receive: (id: string, body: ReceiveStockTransferRequest = {}) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/receive`, body),
  cancel: (id: string) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/cancel`, {}),
};

function masterListQuery(params?: ListMasterQuery): string {
  const q = new URLSearchParams();
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function priceListListQuery(params?: ListPriceListsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function stockLevelsQuery(params?: ListStockLevelsQuery): string {
  const q = new URLSearchParams();
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.binId) q.set('binId', params.binId);
  if (params?.lotCode !== undefined) q.set('lotCode', params.lotCode);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function lotsListQuery(params?: ListLotsQuery): string {
  const q = new URLSearchParams();
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.status) q.set('status', params.status);
  if (params?.code !== undefined) q.set('code', params.code);
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function reorderSuggestionsQuery(params?: ListReorderSuggestionsQuery): string {
  const q = new URLSearchParams();
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function movementListQuery(params?: ListStockMovementsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.binId) q.set('binId', params.binId);
  if (params?.lotCode !== undefined) q.set('lotCode', params.lotCode);
  if (params?.type) q.set('type', params.type);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseOrderListQuery(params?: ListPurchaseOrdersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.vendorId) q.set('vendorId', params.vendorId);
  if (params?.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesOrderListQuery(params?: ListSalesOrdersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.customerId) q.set('customerId', params.customerId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseApi = {
  listVendors: (params?: ListMasterQuery) =>
    requestPaged<VendorDto>(`/vendors${masterListQuery(params)}`),
  getVendor: (id: string) => apiGet<VendorDto>(`/vendors/${id}`),
  createVendor: (body: CreateVendorRequest) => apiPost<VendorDto>('/vendors', body),
  updateVendor: (id: string, body: UpdateVendorRequest) =>
    apiPut<VendorDto>(`/vendors/${id}`, body),
  deleteVendor: (id: string) => apiDelete(`/vendors/${id}`),
  restoreVendor: (id: string) => apiPost<VendorDto>(`/vendors/${id}/restore`, {}),
  listOrders: (params?: ListPurchaseOrdersQuery) =>
    requestPaged<PurchaseOrderDto>(`/purchase-orders${purchaseOrderListQuery(params)}`),
  createOrder: (body: CreatePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>('/purchase-orders', body),
  updateOrder: (id: string, body: UpdatePurchaseOrderRequest) =>
    apiPut<PurchaseOrderDto>(`/purchase-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/purchase-orders/${id}`),
  submitOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/submit`, {}),
  cancelOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/cancel`, {}),
  receiveOrder: (id: string, body: ReceivePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/receive`, body),
  unreceiveOrder: (id: string, body: UnreceivePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/unreceive`, body),
};

function purchaseRfqListQuery(params?: ListPurchaseRfqsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseRfqApi = {
  list: (params?: ListPurchaseRfqsQuery) =>
    requestPaged<PurchaseRfqDto>(`/purchase-rfqs${purchaseRfqListQuery(params)}`),
  create: (body: CreatePurchaseRfqRequest) =>
    apiPost<PurchaseRfqDto>('/purchase-rfqs', body),
  update: (id: string, body: UpdatePurchaseRfqRequest) =>
    apiPut<PurchaseRfqDto>(`/purchase-rfqs/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-rfqs/${id}`),
  send: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/send`, {}),
  accept: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/accept`, {}),
  reject: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/reject`, {}),
  cancel: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/cancel`, {}),
  convert: (id: string) =>
    apiPost<ConvertPurchaseRfqResult>(`/purchase-rfqs/${id}/convert`, {}),
};

function purchaseReturnListQuery(params?: ListPurchaseReturnsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseOrderId) q.set('purchaseOrderId', params.purchaseOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseReturnApi = {
  list: (params?: ListPurchaseReturnsQuery) =>
    requestPaged<PurchaseReturnDto>(`/purchase-returns${purchaseReturnListQuery(params)}`),
  create: (body: CreatePurchaseReturnRequest) =>
    apiPost<PurchaseReturnDto>('/purchase-returns', body),
  submit: (id: string) => apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/submit`, {}),
  cancel: (id: string) => apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/cancel`, {}),
  delete: (id: string) => apiDelete(`/purchase-returns/${id}`),
  postReturn: (id: string, body: PostPurchaseReturnRequest) =>
    apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/return`, body),
};

function salesReturnListQuery(params?: ListSalesReturnsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const salesReturnApi = {
  list: (params?: ListSalesReturnsQuery) =>
    requestPaged<SalesReturnDto>(`/sales-returns${salesReturnListQuery(params)}`),
  create: (body: CreateSalesReturnRequest) =>
    apiPost<SalesReturnDto>('/sales-returns', body),
  submit: (id: string, body: SubmitSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/submit`, body),
  confirm: (id: string, body: ConfirmSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/confirm`, body),
  cancel: (id: string) => apiPost<SalesReturnDto>(`/sales-returns/${id}/cancel`, {}),
  delete: (id: string) => apiDelete(`/sales-returns/${id}`),
  receive: (id: string, body: ReceiveSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/receive`, body),
};

function salesQuoteListQuery(params?: ListSalesQuotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const salesQuoteApi = {
  list: (params?: ListSalesQuotesQuery) =>
    requestPaged<SalesQuoteDto>(`/sales-quotes${salesQuoteListQuery(params)}`),
  create: (body: CreateSalesQuoteRequest) =>
    apiPost<SalesQuoteDto>('/sales-quotes', body),
  update: (id: string, body: UpdateSalesQuoteRequest) =>
    apiPut<SalesQuoteDto>(`/sales-quotes/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-quotes/${id}`),
  send: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/send`, {}),
  accept: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/accept`, {}),
  reject: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/reject`, {}),
  cancel: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/cancel`, {}),
  convert: (id: string) =>
    apiPost<ConvertSalesQuoteResult>(`/sales-quotes/${id}/convert`, {}),
};

function salesInvoiceListQuery(params?: ListSalesInvoicesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const salesInvoiceApi = {
  list: (params?: ListSalesInvoicesQuery) =>
    requestPaged<SalesInvoiceDto>(`/sales-invoices${salesInvoiceListQuery(params)}`),
  create: (body: CreateSalesInvoiceRequest) =>
    apiPost<SalesInvoiceDto>('/sales-invoices', body),
  update: (id: string, body: UpdateSalesInvoiceRequest) =>
    apiPut<SalesInvoiceDto>(`/sales-invoices/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-invoices/${id}`),
  issue: (id: string) => apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/issue`, {}),
  submit: (id: string) =>
    apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/submit`, {}),
  cancel: (id: string) => apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordSalesPaymentRequest) =>
    apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/payments`, body),
};

function purchaseInvoiceListQuery(params?: ListPurchaseInvoicesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseOrderId) q.set('purchaseOrderId', params.purchaseOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseInvoiceApi = {
  list: (params?: ListPurchaseInvoicesQuery) =>
    requestPaged<PurchaseInvoiceDto>(
      `/purchase-invoices${purchaseInvoiceListQuery(params)}`,
    ),
  create: (body: CreatePurchaseInvoiceRequest) =>
    apiPost<PurchaseInvoiceDto>('/purchase-invoices', body),
  update: (id: string, body: UpdatePurchaseInvoiceRequest) =>
    apiPut<PurchaseInvoiceDto>(`/purchase-invoices/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-invoices/${id}`),
  issue: (id: string) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/issue`, {}),
  submit: (id: string) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/submit`, {}),
  cancel: (id: string) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordPurchasePaymentRequest) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/payments`, body),
};

function salesCreditNoteListQuery(params?: ListSalesCreditNotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesReturnId) q.set('salesReturnId', params.salesReturnId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const salesCreditNoteApi = {
  list: (params?: ListSalesCreditNotesQuery) =>
    requestPaged<SalesCreditNoteDto>(
      `/sales-credit-notes${salesCreditNoteListQuery(params)}`,
    ),
  create: (body: CreateSalesCreditNoteRequest) =>
    apiPost<SalesCreditNoteDto>('/sales-credit-notes', body),
  update: (id: string, body: UpdateSalesCreditNoteRequest) =>
    apiPut<SalesCreditNoteDto>(`/sales-credit-notes/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-credit-notes/${id}`),
  issue: (id: string) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/issue`, {}),
  submit: (id: string) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/submit`, {}),
  cancel: (id: string) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordSalesCreditNotePaymentRequest) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/payments`, body),
};

function purchaseDebitNoteListQuery(params?: ListPurchaseDebitNotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseReturnId) q.set('purchaseReturnId', params.purchaseReturnId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseDebitNoteApi = {
  list: (params?: ListPurchaseDebitNotesQuery) =>
    requestPaged<PurchaseDebitNoteDto>(
      `/purchase-debit-notes${purchaseDebitNoteListQuery(params)}`,
    ),
  create: (body: CreatePurchaseDebitNoteRequest) =>
    apiPost<PurchaseDebitNoteDto>('/purchase-debit-notes', body),
  update: (id: string, body: UpdatePurchaseDebitNoteRequest) =>
    apiPut<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-debit-notes/${id}`),
  issue: (id: string) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/issue`, {}),
  submit: (id: string) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/submit`, {}),
  cancel: (id: string) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordPurchaseDebitNotePaymentRequest) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/payments`, body),
};

function financeAgingQuery(params?: FinanceAgingQuery): string {
  const q = new URLSearchParams();
  if (params?.asOf) q.set('asOf', params.asOf);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const financeAgingApi = {
  ar: (params?: FinanceAgingQuery) =>
    apiGet<FinanceAgingSummaryDto>(`/finance/ar-aging${financeAgingQuery(params)}`),
  ap: (params?: FinanceAgingQuery) =>
    apiGet<FinanceAgingSummaryDto>(`/finance/ap-aging${financeAgingQuery(params)}`),
};

function taxRateListQuery(params?: ListTaxRatesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const taxRateApi = {
  list: (params?: ListTaxRatesQuery) =>
    requestPaged<TaxRateDto>(`/tax-rates${taxRateListQuery(params)}`),
  create: (body: CreateTaxRateRequest) => apiPost<TaxRateDto>('/tax-rates', body),
  update: (id: string, body: UpdateTaxRateRequest) =>
    apiPut<TaxRateDto>(`/tax-rates/${id}`, body),
  delete: (id: string) => apiDelete(`/tax-rates/${id}`),
};

function glAccountListQuery(params?: ListGlAccountsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const glAccountApi = {
  list: (params?: ListGlAccountsQuery) =>
    requestPaged<GlAccountDto>(`/gl/accounts${glAccountListQuery(params)}`),
  create: (body: CreateGlAccountRequest) =>
    apiPost<GlAccountDto>('/gl/accounts', body),
  update: (id: string, body: UpdateGlAccountRequest) =>
    apiPut<GlAccountDto>(`/gl/accounts/${id}`, body),
  delete: (id: string) => apiDelete(`/gl/accounts/${id}`),
  balances: (params?: GlAccountBalancesQuery) => {
    const q = new URLSearchParams();
    if (params?.asOf) q.set('asOf', params.asOf);
    if (params?.page != null) q.set('page', String(params.page));
    if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
    const s = q.toString();
    return requestPaged<GlAccountBalanceDto>(
      `/gl/account-balances${s ? `?${s}` : ''}`,
    );
  },
};

function glJournalListQuery(params?: ListGlJournalsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.sourceType) q.set('sourceType', params.sourceType);
  if (params.sourceId) q.set('sourceId', params.sourceId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const glJournalApi = {
  list: (params?: ListGlJournalsQuery) =>
    requestPaged<GlJournalDto>(`/gl/journals${glJournalListQuery(params)}`),
  get: (id: string) => apiGet<GlJournalDto>(`/gl/journals/${id}`),
  create: (body: CreateGlJournalRequest) =>
    apiPost<GlJournalDto>('/gl/journals', body),
  update: (id: string, body: UpdateGlJournalRequest) =>
    apiPut<GlJournalDto>(`/gl/journals/${id}`, body),
  delete: (id: string) => apiDelete(`/gl/journals/${id}`),
  post: (id: string) => apiPost<GlJournalDto>(`/gl/journals/${id}/post`, {}),
  submit: (id: string) =>
    apiPost<GlJournalDto>(`/gl/journals/${id}/submit`, {}),
  reverse: (id: string, body: ReverseGlJournalRequest = {}) =>
    apiPost<GlJournalDto>(`/gl/journals/${id}/reverse`, body),
  yearEndClose: (body: YearEndPlCloseRequest) =>
    apiPost<GlJournalDto>('/gl/year-end-close', body),
  monthEndClose: (body: MonthEndPlCloseRequest) =>
    apiPost<GlJournalDto>('/gl/month-end-close', body),
  fxExposure: (params?: {
    asOf?: string;
    rates?: FxRevaluationRequest['rates'];
  }) => {
    const q = new URLSearchParams();
    if (params?.asOf) q.set('asOf', params.asOf);
    if (params?.rates?.length) {
      q.set('rates', JSON.stringify(params.rates));
    }
    const s = q.toString();
    return apiGet<FxExposureDto>(`/gl/fx-exposure${s ? `?${s}` : ''}`);
  },
  fxRevaluation: (body: FxRevaluationRequest) =>
    apiPost<GlJournalDto>('/gl/fx-revaluation', body),
  cashFlow: (params: {
    from: string;
    to: string;
    method?: 'direct' | 'indirect';
  }) => {
    const q = new URLSearchParams({
      from: params.from,
      to: params.to,
    });
    if (params.method) q.set('method', params.method);
    return apiGet<CashFlowStatementDto>(`/gl/cash-flow?${q.toString()}`);
  },
};

function cashFlowMappingListQuery(
  params?: ListCashFlowAccountMappingsQuery,
): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const cashFlowMappingApi = {
  list: (params?: ListCashFlowAccountMappingsQuery) =>
    requestPaged<CashFlowAccountMappingDto>(
      `/gl/cash-flow-mappings${cashFlowMappingListQuery(params)}`,
    ),
  create: (body: CreateCashFlowAccountMappingRequest) =>
    apiPost<CashFlowAccountMappingDto>('/gl/cash-flow-mappings', body),
  update: (id: string, body: UpdateCashFlowAccountMappingRequest) =>
    apiPut<CashFlowAccountMappingDto>(`/gl/cash-flow-mappings/${id}`, body),
  delete: (id: string) => apiDelete(`/gl/cash-flow-mappings/${id}`),
};

export const accountingPeriodApi = {
  list: (params?: { year?: number; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.year != null) q.set('year', String(params.year));
    if (params?.status) q.set('status', params.status);
    const s = q.toString();
    return apiGet<AccountingPeriodDto[]>(
      `/accounting-periods${s ? `?${s}` : ''}`,
    );
  },
  ensureYear: (body: EnsureAccountingPeriodsYearRequest) =>
    apiPost<AccountingPeriodDto[]>('/accounting-periods/ensure-year', body),
  close: (id: string) =>
    apiPost<AccountingPeriodDto>(`/accounting-periods/${id}/close`, {}),
  reopen: (id: string) =>
    apiPost<AccountingPeriodDto>(`/accounting-periods/${id}/reopen`, {}),
};

function bankAccountListQuery(params?: ListBankAccountsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const bankAccountApi = {
  list: (params?: ListBankAccountsQuery) =>
    requestPaged<BankAccountDto>(
      `/bank-accounts${bankAccountListQuery(params)}`,
    ),
  create: (body: CreateBankAccountRequest) =>
    apiPost<BankAccountDto>('/bank-accounts', body),
  update: (id: string, body: UpdateBankAccountRequest) =>
    apiPut<BankAccountDto>(`/bank-accounts/${id}`, body),
  delete: (id: string) => apiDelete(`/bank-accounts/${id}`),
  candidates: (id: string, params?: { from?: string; to?: string }) => {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    const s = q.toString();
    return apiGet<BankReconCandidateDto[]>(
      `/bank-accounts/${id}/recon-candidates${s ? `?${s}` : ''}`,
    );
  },
};

function bankStatementListQuery(params?: ListBankStatementsQuery): string {
  const q = new URLSearchParams();
  if (params?.bankAccountId) q.set('bankAccountId', params.bankAccountId);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const bankStatementApi = {
  list: (params?: ListBankStatementsQuery) =>
    requestPaged<BankStatementDto>(
      `/bank-statements${bankStatementListQuery(params)}`,
    ),
  get: (id: string) => apiGet<BankStatementDto>(`/bank-statements/${id}`),
  create: (body: CreateBankStatementRequest) =>
    apiPost<BankStatementDto>('/bank-statements', body),
  update: (id: string, body: UpdateBankStatementRequest) =>
    apiPut<BankStatementDto>(`/bank-statements/${id}`, body),
  delete: (id: string) => apiDelete(`/bank-statements/${id}`),
  import: (id: string, body: ImportBankStatementRequest) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/import`, body),
  match: (id: string, body: MatchBankStatementLineRequest) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/match`, body),
  unmatch: (id: string, lineId: string) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/unmatch`, { lineId }),
  complete: (id: string) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/complete`, {}),
  reopen: (id: string) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/reopen`, {}),
};

export const dashboardApi = {
  summary: () => apiGet<DashboardSummaryDto>('/dashboard/summary'),
};

export const salesApi = {
  listCustomers: (params?: ListMasterQuery) =>
    requestPaged<CustomerDto>(`/customers${masterListQuery(params)}`),
  getCustomer: (id: string) => apiGet<CustomerDto>(`/customers/${id}`),
  createCustomer: (body: CreateCustomerRequest) =>
    apiPost<CustomerDto>('/customers', body),
  updateCustomer: (id: string, body: UpdateCustomerRequest) =>
    apiPut<CustomerDto>(`/customers/${id}`, body),
  deleteCustomer: (id: string) => apiDelete(`/customers/${id}`),
  restoreCustomer: (id: string) =>
    apiPost<CustomerDto>(`/customers/${id}/restore`, {}),
  listPriceLists: (params?: ListPriceListsQuery) =>
    requestPaged<PriceListDto>(`/price-lists${priceListListQuery(params)}`),
  getPriceList: (id: string) => apiGet<PriceListDto>(`/price-lists/${id}`),
  createPriceList: (body: CreatePriceListRequest) =>
    apiPost<PriceListDto>('/price-lists', body),
  updatePriceList: (id: string, body: UpdatePriceListRequest) =>
    apiPut<PriceListDto>(`/price-lists/${id}`, body),
  deletePriceList: (id: string) => apiDelete(`/price-lists/${id}`),
  resolvePrice: (body: ResolveSalesPriceRequest) =>
    apiPost<ResolveSalesPriceDto>('/sales-prices/resolve', body),
  listOrders: (params?: ListSalesOrdersQuery) =>
    requestPaged<SalesOrderDto>(`/sales-orders${salesOrderListQuery(params)}`),
  createOrder: (body: CreateSalesOrderRequest) =>
    apiPost<SalesOrderDto>('/sales-orders', body),
  updateOrder: (id: string, body: UpdateSalesOrderRequest) =>
    apiPut<SalesOrderDto>(`/sales-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/sales-orders/${id}`),
  submitOrder: (id: string, body: SubmitSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/submit`, body),
  confirmOrder: (id: string, body: ConfirmSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/confirm`, body),
  cancelOrder: (id: string) => apiPost<SalesOrderDto>(`/sales-orders/${id}/cancel`, {}),
  shipOrder: (id: string, body: ShipSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/ship`, body),
  unshipOrder: (id: string, body: UnshipSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/unship`, body),
  getPurchaseShortage: (id: string, warehouseId: string) =>
    apiGet<SalesOrderPurchaseShortageDto>(
      `/sales-orders/${id}/purchase-shortage?warehouseId=${encodeURIComponent(warehouseId)}`,
    ),
  createPurchaseFromOrder: (id: string, body: CreateSalesOrderPurchaseRequest) =>
    apiPost<PurchaseOrderDto>(`/sales-orders/${id}/purchase-orders`, body),
};

export const organizationApi = {
  currentTenant: () => apiGet<TenantDto | null>('/tenants/current'),
  updateCurrentTenant: (body: { baseCurrency: string }) =>
    apiPut<TenantDto>('/tenants/current', body),
  listOrganizations: (type?: 'ORGANIZATION' | 'DEPARTMENT') =>
    apiGet<OrganizationDto[]>(
      type ? `/organizations?type=${encodeURIComponent(type)}` : '/organizations',
    ),
  createOrganization: (body: CreateOrganizationRequest) =>
    apiPost<OrganizationDto>('/organizations', body),
  updateOrganization: (id: string, body: UpdateOrganizationRequest) =>
    apiPut<OrganizationDto>(`/organizations/${id}`, body),
  deleteOrganization: (id: string) => apiDelete(`/organizations/${id}`),
};

function attendanceListQuery(params?: ListAttendanceRecordsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function employeeListQuery(params?: ListEmployeesQuery): string {
  const q = new URLSearchParams();
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const employeeApi = {
  list: (params?: ListEmployeesQuery) =>
    requestPaged<EmployeeDto>(`/employees${employeeListQuery(params)}`),
  get: (id: string) => apiGet<EmployeeDto>(`/employees/${id}`),
  create: (body: CreateEmployeeRequest) =>
    apiPost<EmployeeDto>('/employees', body),
  update: (id: string, body: UpdateEmployeeRequest) =>
    apiPut<EmployeeDto>(`/employees/${id}`, body),
  delete: (id: string) => apiDelete(`/employees/${id}`),
  restore: (id: string) => apiPost<EmployeeDto>(`/employees/${id}/restore`, {}),
};

export const attendanceApi = {
  list: (params?: ListAttendanceRecordsQuery) =>
    requestPaged<AttendanceRecordDto>(
      `/attendance-records${attendanceListQuery(params)}`,
    ),
  create: (body: CreateAttendanceRecordRequest) =>
    apiPost<AttendanceRecordDto>('/attendance-records', body),
  update: (id: string, body: UpdateAttendanceRecordRequest) =>
    apiPut<AttendanceRecordDto>(`/attendance-records/${id}`, body),
  delete: (id: string) => apiDelete(`/attendance-records/${id}`),
};

function punchListQuery(params?: ListPunchEventsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const punchApi = {
  list: (params?: ListPunchEventsQuery) =>
    requestPaged<PunchEventDto>(`/attendance/punches${punchListQuery(params)}`),
  import: (body: ImportPunchEventsRequest) =>
    apiPost<ImportPunchEventsResult>('/attendance/punches/import', body),
};

function punchDeviceListQuery(params?: ListPunchDevicesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const punchDeviceApi = {
  list: (params?: ListPunchDevicesQuery) =>
    requestPaged<PunchDeviceDto>(
      `/punch-devices${punchDeviceListQuery(params)}`,
    ),
  create: (body: CreatePunchDeviceRequest) =>
    apiPost<PunchDeviceWithTokenDto>('/punch-devices', body),
  update: (id: string, body: UpdatePunchDeviceRequest) =>
    apiPut<PunchDeviceDto>(`/punch-devices/${id}`, body),
  delete: (id: string) => apiDelete(`/punch-devices/${id}`),
  rotateToken: (id: string) =>
    apiPost<PunchDeviceWithTokenDto>(`/punch-devices/${id}/rotate-token`, {}),
};

function shiftReportQuery(params?: ListShiftAttendanceReportQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.employeeId) q.set('employeeId', params.employeeId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function workShiftListQuery(params?: ListWorkShiftsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const workShiftApi = {
  list: (params?: ListWorkShiftsQuery) =>
    requestPaged<WorkShiftDto>(`/work-shifts${workShiftListQuery(params)}`),
  create: (body: CreateWorkShiftRequest) =>
    apiPost<WorkShiftDto>('/work-shifts', body),
  update: (id: string, body: UpdateWorkShiftRequest) =>
    apiPut<WorkShiftDto>(`/work-shifts/${id}`, body),
  delete: (id: string) => apiDelete(`/work-shifts/${id}`),
  report: (params: ListShiftAttendanceReportQuery) =>
    apiGet<ShiftAttendanceReportRowDto[]>(
      `/attendance/shift-report${shiftReportQuery(params)}`,
    ),
};

function shiftRosterQuery(params?: ListShiftRosterQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.employeeId) q.set('employeeId', params.employeeId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const shiftRosterApi = {
  list: (params: ListShiftRosterQuery) =>
    apiGet<ShiftRosterEntryDto[]>(`/shift-roster${shiftRosterQuery(params)}`),
  upsert: (body: UpsertShiftRosterRequest) =>
    apiPut<ShiftRosterEntryDto[]>('/shift-roster', body),
  clear: (body: ClearShiftRosterRequest) =>
    apiPost<{ deleted: number }>('/shift-roster/clear', body),
};

function leaveListQuery(params?: ListLeaveRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.status) q.set('status', params.status);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function overtimeListQuery(params?: ListOvertimeRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.status) q.set('status', params.status);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function payrollListQuery(params?: ListPayrollRunsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.year != null) q.set('year', String(params.year));
  if (params.month != null) q.set('month', String(params.month));
  if (params.status) q.set('status', params.status);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const leaveRequestApi = {
  list: (params?: ListLeaveRequestsQuery) =>
    requestPaged<LeaveRequestDto>(`/leave-requests${leaveListQuery(params)}`),
  get: (id: string) => apiGet<LeaveRequestDto>(`/leave-requests/${id}`),
  create: (body: CreateLeaveRequestRequest) =>
    apiPost<LeaveRequestDto>('/leave-requests', body),
  update: (id: string, body: UpdateLeaveRequestRequest) =>
    apiPut<LeaveRequestDto>(`/leave-requests/${id}`, body),
  delete: (id: string) => apiDelete(`/leave-requests/${id}`),
  submit: (id: string) =>
    apiPost<LeaveRequestDto>(`/leave-requests/${id}/submit`, {}),
  approve: (id: string) =>
    apiPost<LeaveRequestDto>(`/leave-requests/${id}/approve`, {}),
  reject: (id: string) =>
    apiPost<LeaveRequestDto>(`/leave-requests/${id}/reject`, {}),
  cancel: (id: string) =>
    apiPost<LeaveRequestDto>(`/leave-requests/${id}/cancel`, {}),
};

function leavePolicyListQuery(params?: ListLeavePoliciesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const leavePolicyApi = {
  list: (params?: ListLeavePoliciesQuery) =>
    requestPaged<LeavePolicyDto>(
      `/leave-policies${leavePolicyListQuery(params)}`,
    ),
  create: (body: CreateLeavePolicyRequest) =>
    apiPost<LeavePolicyDto>('/leave-policies', body),
  update: (id: string, body: UpdateLeavePolicyRequest) =>
    apiPut<LeavePolicyDto>(`/leave-policies/${id}`, body),
  delete: (id: string) => apiDelete(`/leave-policies/${id}`),
};

function leaveEntitlementQuery(params?: ListLeaveEntitlementsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.leaveType) q.set('leaveType', params.leaveType);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const leaveEntitlementApi = {
  list: (params?: ListLeaveEntitlementsQuery) =>
    apiGet<LeaveEntitlementDto[]>(
      `/leave-entitlements${leaveEntitlementQuery(params)}`,
    ),
  upsert: (body: UpsertLeaveEntitlementRequest) =>
    apiPut<LeaveEntitlementDto>('/leave-entitlements', body),
  delete: (id: string) => apiDelete(`/leave-entitlements/${id}`),
};

function leaveBalanceQuery(params?: ListLeaveBalancesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.year != null) q.set('year', String(params.year));
  if (params.leaveType) q.set('leaveType', params.leaveType);
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const leaveBalanceApi = {
  list: (params?: ListLeaveBalancesQuery) =>
    requestPaged<LeaveBalanceDto>(
      `/leave-balances${leaveBalanceQuery(params)}`,
    ),
  accrue: (body: AccrueLeaveBalancesRequest) =>
    apiPost<AccrueLeaveBalancesResult>('/leave-balances/accrue', body),
  carryover: (body: CarryoverLeaveBalancesRequest) =>
    apiPost<CarryoverLeaveBalancesResult>('/leave-balances/carryover', body),
};

export const overtimeRequestApi = {
  list: (params?: ListOvertimeRequestsQuery) =>
    requestPaged<OvertimeRequestDto>(
      `/overtime-requests${overtimeListQuery(params)}`,
    ),
  get: (id: string) => apiGet<OvertimeRequestDto>(`/overtime-requests/${id}`),
  create: (body: CreateOvertimeRequestRequest) =>
    apiPost<OvertimeRequestDto>('/overtime-requests', body),
  update: (id: string, body: UpdateOvertimeRequestRequest) =>
    apiPut<OvertimeRequestDto>(`/overtime-requests/${id}`, body),
  delete: (id: string) => apiDelete(`/overtime-requests/${id}`),
  submit: (id: string) =>
    apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/submit`, {}),
  approve: (id: string) =>
    apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/approve`, {}),
  reject: (id: string) =>
    apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/reject`, {}),
  cancel: (id: string) =>
    apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/cancel`, {}),
};

export const payrollRunApi = {
  list: (params?: ListPayrollRunsQuery) =>
    requestPaged<PayrollRunDto>(`/payroll-runs${payrollListQuery(params)}`),
  get: (id: string) => apiGet<PayrollRunDto>(`/payroll-runs/${id}`),
  create: (body: CreatePayrollRunRequest) =>
    apiPost<PayrollRunDto>('/payroll-runs', body),
  recalculate: (id: string) =>
    apiPost<PayrollRunDto>(`/payroll-runs/${id}/recalculate`, {}),
  post: (id: string) => apiPost<PayrollRunDto>(`/payroll-runs/${id}/post`, {}),
  payout: (id: string, body: PayoutPayrollRunRequest = {}) =>
    apiPost<PayrollRunDto>(`/payroll-runs/${id}/payout`, body),
  cancel: (id: string) =>
    apiPost<PayrollRunDto>(`/payroll-runs/${id}/cancel`, {}),
};

export const payrollGlMappingApi = {
  get: () => apiGet<PayrollGlMappingDto>('/payroll-gl-mapping'),
  update: (body: UpdatePayrollGlMappingRequest) =>
    apiPut<PayrollGlMappingDto>('/payroll-gl-mapping', body),
};

function workOrderListQuery(params?: ListWorkOrdersQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.itemId) q.set('itemId', params.itemId);
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function bomListQuery(params?: ListBomsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const bomApi = {
  list: (params?: ListBomsQuery) =>
    requestPaged<BomDto>(`/boms${bomListQuery(params)}`),
  get: (id: string) => apiGet<BomDto>(`/boms/${id}`),
  create: (body: CreateBomRequest) => apiPost<BomDto>('/boms', body),
  update: (id: string, body: UpdateBomRequest) =>
    apiPut<BomDto>(`/boms/${id}`, body),
  delete: (id: string) => apiDelete(`/boms/${id}`),
};

function workCenterListQuery(params?: ListWorkCentersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const workCenterApi = {
  list: (params?: ListWorkCentersQuery) =>
    requestPaged<WorkCenterDto>(`/work-centers${workCenterListQuery(params)}`),
  get: (id: string) => apiGet<WorkCenterDto>(`/work-centers/${id}`),
  create: (body: CreateWorkCenterRequest) =>
    apiPost<WorkCenterDto>('/work-centers', body),
  update: (id: string, body: UpdateWorkCenterRequest) =>
    apiPut<WorkCenterDto>(`/work-centers/${id}`, body),
  delete: (id: string) => apiDelete(`/work-centers/${id}`),
  listChangeoverRules: (id: string) =>
    apiGet<WorkCenterChangeoverRuleDto[]>(
      `/work-centers/${id}/changeover-rules`,
    ),
  createChangeoverRule: (
    id: string,
    body: CreateWorkCenterChangeoverRuleRequest,
  ) =>
    apiPost<WorkCenterChangeoverRuleDto>(
      `/work-centers/${id}/changeover-rules`,
      body,
    ),
  updateChangeoverRule: (
    id: string,
    ruleId: string,
    body: UpdateWorkCenterChangeoverRuleRequest,
  ) =>
    apiPut<WorkCenterChangeoverRuleDto>(
      `/work-centers/${id}/changeover-rules/${ruleId}`,
      body,
    ),
  deleteChangeoverRule: (id: string, ruleId: string) =>
    apiDelete(`/work-centers/${id}/changeover-rules/${ruleId}`),
};

function capacityQuery(
  params?: CapacityLoadQuery | CapacityCalendarQuery,
): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if ('startDate' in params && params.startDate) {
    q.set('startDate', params.startDate);
  }
  if (params.horizonDays != null) q.set('horizonDays', String(params.horizonDays));
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const capacityApi = {
  load: (params?: CapacityLoadQuery) =>
    apiGet<CapacityLoadDto>(`/capacity/load${capacityQuery(params)}`),
  calendar: (params?: CapacityCalendarQuery) =>
    apiGet<CapacityCalendarDto>(`/capacity/calendar${capacityQuery(params)}`),
  schedule: (body: CapacityScheduleRequest = {}) =>
    apiPost<CapacityScheduleDto>('/capacity/schedule', body),
};

function routingListQuery(params?: ListRoutingsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const routingApi = {
  list: (params?: ListRoutingsQuery) =>
    requestPaged<RoutingDto>(`/routings${routingListQuery(params)}`),
  get: (id: string) => apiGet<RoutingDto>(`/routings/${id}`),
  create: (body: CreateRoutingRequest) =>
    apiPost<RoutingDto>('/routings', body),
  update: (id: string, body: UpdateRoutingRequest) =>
    apiPut<RoutingDto>(`/routings/${id}`, body),
  delete: (id: string) => apiDelete(`/routings/${id}`),
};

export const workOrderApi = {
  list: (params?: ListWorkOrdersQuery) =>
    requestPaged<WorkOrderDto>(`/work-orders${workOrderListQuery(params)}`),
  get: (id: string) => apiGet<WorkOrderDto>(`/work-orders/${id}`),
  create: (body: CreateWorkOrderRequest) =>
    apiPost<WorkOrderDto>('/work-orders', body),
  update: (id: string, body: UpdateWorkOrderRequest) =>
    apiPut<WorkOrderDto>(`/work-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/work-orders/${id}`),
  submit: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/submit`, {}),
  release: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/release`, {}),
  issue: (id: string, body: IssueWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/issue`, body),
  unissue: (id: string, body: UnissueWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/unissue`, body),
  kitStatus: (id: string) =>
    apiGet<WorkOrderKitStatusDto>(`/work-orders/${id}/kit-status`),
  lockKit: (id: string) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/kit-lock`, {}),
  unlockKit: (id: string) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/kit-unlock`, {}),
  complete: (id: string, body: CompleteWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/complete`, body),
  scrap: (id: string, body: ScrapWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/scrap`, body),
  cancel: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/cancel`, {}),
  completeOperation: (
    id: string,
    operationId: string,
    body: CompleteWorkOrderOperationRequest = {},
  ) =>
    apiPost<WorkOrderDto>(
      `/work-orders/${id}/operations/${operationId}/complete`,
      body,
    ),
  uncompleteOperation: (id: string, operationId: string) =>
    apiPost<WorkOrderDto>(
      `/work-orders/${id}/operations/${operationId}/uncomplete`,
      {},
    ),
};

function subcontractListQuery(params?: ListSubcontractOrdersQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.itemId) q.set('itemId', params.itemId);
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const subcontractOrderApi = {
  list: (params?: ListSubcontractOrdersQuery) =>
    requestPaged<SubcontractOrderDto>(
      `/subcontract-orders${subcontractListQuery(params)}`,
    ),
  get: (id: string) => apiGet<SubcontractOrderDto>(`/subcontract-orders/${id}`),
  create: (body: CreateSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>('/subcontract-orders', body),
  update: (id: string, body: UpdateSubcontractOrderRequest) =>
    apiPut<SubcontractOrderDto>(`/subcontract-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/subcontract-orders/${id}`),
  submit: (id: string) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/submit`, {}),
  issue: (id: string, body: IssueSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/issue`, body),
  unissue: (id: string, body: UnissueSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/unissue`, body),
  receive: (id: string, body: ReceiveSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/receive`, body),
  cancel: (id: string) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/cancel`, {}),
};

export const mrpApi = {
  netRequirements: (body: MrpNetRequirementsRequest) =>
    apiPost<MrpNetRequirementsDto>('/mrp/net-requirements', body),
  demandNetRequirements: (body: MrpDemandNetRequirementsRequest) =>
    apiPost<MrpDemandNetRequirementsDto>('/mrp/demand-net-requirements', body),
  createPurchaseOrder: (body: CreateMrpPurchaseOrderRequest) =>
    apiPost<CreateMrpPurchaseOrderResultDto>('/mrp/purchase-orders', body),
  createWorkOrders: (body: CreateMrpWorkOrderRequest) =>
    apiPost<CreateMrpWorkOrderResultDto>('/mrp/work-orders', body),
};

function approvalListQuery(params?: ListApprovalRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.documentType) q.set('documentType', params.documentType);
  if (params.documentId) q.set('documentId', params.documentId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const approvalApi = {
  list: (params?: ListApprovalRequestsQuery) =>
    requestPaged<ApprovalRequestDto>(
      `/approval-requests${approvalListQuery(params)}`,
    ),
  get: (id: string) => apiGet<ApprovalRequestDto>(`/approval-requests/${id}`),
  approve: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/approve`, body),
  reject: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/reject`, body),
  cancel: (id: string, body: DecideApprovalRequestRequest = {}) =>
    apiPost<ApprovalRequestDto>(`/approval-requests/${id}/cancel`, body),
  listFlows: (documentType?: string) => {
    const q = documentType
      ? `?documentType=${encodeURIComponent(documentType)}`
      : '';
    return apiGet<ApprovalFlowDto[]>(`/approval-flows${q}`);
  },
  getFlow: (documentType: string) =>
    apiGet<ApprovalFlowDto | null>(`/approval-flows/${documentType}`),
  upsertFlow: (documentType: string, body: UpsertApprovalFlowRequest) =>
    apiPut<ApprovalFlowDto>(`/approval-flows/${documentType}`, body),
};

function rolesListQuery(params?: ListRolesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function usersListQuery(params?: ListUsersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const rbacApi = {
  listPermissions: () => apiGet<PermissionDto[]>('/permissions'),
  listRoles: (params?: ListRolesQuery) =>
    requestPaged<RoleDto>(`/roles${rolesListQuery(params)}`),
  createRole: (body: CreateRoleRequest) => apiPost<RoleDto>('/roles', body),
  updateRole: (id: string, body: UpdateRoleRequest) =>
    apiPut<RoleDto>(`/roles/${id}`, body),
  setRolePermissions: (id: string, body: SetRolePermissionsRequest) =>
    apiPut<RoleDto>(`/roles/${id}/permissions`, body),
  deleteRole: (id: string) => apiDelete(`/roles/${id}`),
};

export const usersApi = {
  listUsers: (params?: ListUsersQuery) =>
    requestPaged<UserDto>(`/users${usersListQuery(params)}`),
  createUser: (body: CreateUserRequest) => apiPost<UserDto>('/users', body),
  updateUser: (userId: string, body: UpdateUserRequest) =>
    apiPut<UserDto>(`/users/${userId}`, body),
  setPassword: (userId: string, body: SetUserPasswordRequest) =>
    apiPut<UserDto>(`/users/${userId}/password`, body),
  assignRoles: (userId: string, body: AssignRolesRequest) =>
    apiPut<UserDto>(`/users/${userId}/roles`, body),
};
