import type { GlAccountType, GlJournalStatus } from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

export interface TaxRateDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  rate: number;
  isDefault: boolean;
  isActive: boolean;
}

export type ListTaxRatesQuery = PageQuery;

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
  /** ISO 4217 when foreign cash; null = tenant base. */
  currency: string | null;
}

export type ListGlAccountsQuery = PageQuery;

export interface CreateGlAccountRequest {
  code: string;
  name: string;
  type: GlAccountType;
  isPostable?: boolean;
  currency?: string | null;
}

export interface UpdateGlAccountRequest {
  code?: string;
  name?: string;
  type?: GlAccountType;
  isPostable?: boolean;
  currency?: string | null;
}

export interface GlJournalLineDto {
  id: string;
  accountId: string;
  debit: number;
  credit: number;
  foreignDebit: number | null;
  foreignCredit: number | null;
  exchangeRate: number | null;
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
    foreignDebit?: number;
    foreignCredit?: number;
    exchangeRate?: number;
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
    foreignDebit?: number;
    foreignCredit?: number;
    exchangeRate?: number;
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
  /** Account currency when foreign cash; null = base. */
  currency: string | null;
  /** Σ(foreignDebit − foreignCredit) when currency set; else null. */
  foreignBalance: number | null;
}

export interface GlAccountBalancesQuery extends PageQuery {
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

export interface FxClosingRateInput {
  currency: string;
  /** Doc → tenant base rate as of revaluation date. */
  rate: number;
}

/** Month-end unrealized FX revaluation for open foreign AR/AP. */
export interface FxRevaluationRequest {
  year: number;
  month: number;
  rates: FxClosingRateInput[];
}

export interface FxExposureLineDto {
  currency: string;
  /** Net open in document currency (AR positive / credit-note negative, etc.). */
  openDocAmount: number;
  atInvoiceRateBase: number;
  atClosingRateBase: number | null;
}

export interface FxCashExposureLineDto {
  accountId: string;
  accountCode: string;
  currency: string;
  foreignBalance: number;
  baseBalance: number;
  atClosingRateBase: number | null;
  delta: number | null;
}

export interface FxExposureDto {
  asOf: string;
  baseCurrency: string;
  ar: {
    atInvoiceRate: number;
    atClosingRate: number | null;
    priorRevalNet: number;
    delta: number | null;
    lines: FxExposureLineDto[];
  };
  ap: {
    atInvoiceRate: number;
    atClosingRate: number | null;
    priorRevalNet: number;
    delta: number | null;
    lines: FxExposureLineDto[];
  };
  /** Foreign-currency cash/bank GL accounts. */
  cash: {
    atBookBase: number;
    atClosingRate: number | null;
    delta: number | null;
    lines: FxCashExposureLineDto[];
  };
  missingCurrencies: string[];
}

export type CashFlowSection = 'operating' | 'investing' | 'financing';

export type CashFlowMethod = 'direct' | 'indirect';

/** Indirect WC bridge role for an account mapping. */
export type CashFlowWcRole = 'none' | 'asset' | 'liability';

export interface CashFlowSectionDto {
  section: CashFlowSection;
  inflow: number;
  outflow: number;
  net: number;
}

/** Indirect-method operating bridge line (netIncome / ΔWC). */
export interface CashFlowAdjustmentDto {
  /** Stable key for i18n (`netIncome`, `delta:1122`, …). */
  key: string;
  /** GL code when key is a balance delta; null for netIncome. */
  accountCode: string | null;
  amount: number;
}

export interface CashFlowStatementDto {
  from: string;
  to: string;
  method: CashFlowMethod;
  openingCash: number;
  closingCash: number;
  sections: CashFlowSectionDto[];
  /** Present when `method=indirect`. */
  operatingAdjustments?: CashFlowAdjustmentDto[];
  netChange: number;
}

/** Tenant GL account → cash-flow section / WC role. */
export interface CashFlowAccountMappingDto extends TenantScoped {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  section: CashFlowSection;
  wcRole: CashFlowWcRole;
  isSystem: boolean;
}

export type ListCashFlowAccountMappingsQuery = PageQuery;

export interface CreateCashFlowAccountMappingRequest {
  accountId: string;
  section: CashFlowSection;
  wcRole?: CashFlowWcRole;
}

export interface UpdateCashFlowAccountMappingRequest {
  section?: CashFlowSection;
  wcRole?: CashFlowWcRole;
}
