export interface ApiSuccess<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Shared master-data list filter (soft-deleted recycle view + paging). */
export interface ListMasterQuery {
  deletedOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

export interface TenantScoped {
  tenantId: string;
}
