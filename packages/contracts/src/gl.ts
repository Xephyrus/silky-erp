import type { GlAccountType, GlJournalStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface TaxRateDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  rate: number;
  isDefault: boolean;
  isActive: boolean;
}

export interface CreateTaxRateRequest {
  code: string;
  name: string;
  rate: number;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface UpdateTaxRateRequest {
  code?: string;
  name?: string;
  rate?: number;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface GlAccountDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  type: GlAccountType;
  isPostable: boolean;
  isSystem: boolean;
}

export interface CreateGlAccountRequest {
  code: string;
  name: string;
  type: GlAccountType;
  isPostable?: boolean;
}

export interface UpdateGlAccountRequest {
  code?: string;
  name?: string;
  type?: GlAccountType;
  isPostable?: boolean;
}

export interface GlJournalLineDto {
  id: string;
  accountId: string;
  debit: number;
  credit: number;
  memo: string | null;
}

export interface GlJournalDto extends TenantScoped {
  id: string;
  number: string;
  status: GlJournalStatus;
  sourceType: string | null;
  sourceId: string | null;
  memo: string | null;
  entryDate: string;
  reversesJournalId: string | null;
  postedAt: string | null;
  lines: GlJournalLineDto[];
}

export interface CreateGlJournalRequest {
  entryDate: string;
  memo?: string;
  lines: Array<{
    accountId: string;
    debit?: number;
    credit?: number;
    memo?: string;
  }>;
}

export interface UpdateGlJournalRequest {
  entryDate?: string;
  memo?: string | null;
  lines?: Array<{
    accountId: string;
    debit?: number;
    credit?: number;
    memo?: string;
  }>;
}

export interface ListGlJournalsQuery {
  page?: number;
  pageSize?: number;
  status?: GlJournalStatus;
  sourceType?: string;
  sourceId?: string;
  /** ISO date YYYY-MM-DD inclusive (entryDate). */
  from?: string;
  /** ISO date YYYY-MM-DD inclusive (entryDate). */
  to?: string;
}

export interface ReverseGlJournalRequest {
  /** Defaults to the original journal entryDate. */
  entryDate?: string;
}

export interface GlAccountBalanceDto {
  accountId: string;
  code: string;
  name: string;
  type: GlAccountType;
  debitTotal: number;
  creditTotal: number;
  /** debitTotal - creditTotal (sign convention for display). */
  balance: number;
}

export interface GlAccountBalancesQuery {
  /** ISO datetime; defaults to now. */
  asOf?: string;
}

export interface YearEndPlCloseRequest {
  /** Calendar year to close (entryDate = YYYY-12-31). */
  year: number;
}

export interface MonthEndPlCloseRequest {
  /** Calendar year. */
  year: number;
  /** Calendar month 1–12 (entryDate = last day of month). */
  month: number;
}

export type CashFlowSection = 'operating' | 'investing' | 'financing';

export interface CashFlowSectionDto {
  section: CashFlowSection;
  inflow: number;
  outflow: number;
  net: number;
}

export interface CashFlowStatementDto {
  from: string;
  to: string;
  openingCash: number;
  closingCash: number;
  sections: CashFlowSectionDto[];
  netChange: number;
}
