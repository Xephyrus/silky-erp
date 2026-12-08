import type { AccountingPeriodStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface AccountingPeriodDto extends TenantScoped {
  id: string;
  code: string;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  status: AccountingPeriodStatus;
  closedAt: string | null;
}

export interface EnsureAccountingPeriodsYearRequest {
  year: number;
}

export interface ListAccountingPeriodsQuery {
  year?: number;
  status?: AccountingPeriodStatus;
}
