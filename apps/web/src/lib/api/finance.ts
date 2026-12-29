import type {
  ListBankStatementsQuery,
  AccountingPeriodDto,
  BankAccountDto,
  BankReconCandidateDto,
  BankReconMatchSuggestionDto,
  BankStatementDto,
  ConfirmBankReconMatchesRequest,
  CreateBankAccountRequest,
  CreateBankStatementRequest,
  CreateGlAccountRequest,
  CreateGlJournalRequest,
  EnsureAccountingPeriodsYearRequest,
  ImportBankStatementRequest,
  ListBankReconMatchSuggestionsQuery,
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
  CreateTaxRateRequest,
  ApplyCustomerAdvanceRequest,
  ApplyVendorAdvanceRequest,
  CreateCustomerAdvanceRequest,
  CreateVendorAdvanceRequest,
  CustomerAdvanceDto,
  FinanceAgingQuery,
  FinanceAgingSummaryDto,
  ListCustomerAdvancesQuery,
  ListVendorAdvancesQuery,
  VendorAdvanceDto,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  ListBankAccountsQuery,
  ListCashFlowAccountMappingsQuery,
  GlAccountBalancesQuery,
  ListGlAccountsQuery,
  ListGlJournalsQuery,
  ListTaxRatesQuery,
  TaxRateDto,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdateTaxRateRequest,
} from '@silky/contracts';
import { apiDelete, apiGet, apiPost, apiPut, requestPaged } from './client';

function financeAgingQuery(params?: FinanceAgingQuery): string {
  const q = new URLSearchParams();
  if (params?.asOf) q.set('asOf', params.asOf);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function customerAdvanceListQuery(params?: ListCustomerAdvancesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.customerId) q.set('customerId', params.customerId);
  if (params?.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function vendorAdvanceListQuery(params?: ListVendorAdvancesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.vendorId) q.set('vendorId', params.vendorId);
  if (params?.purchaseOrderId) q.set('purchaseOrderId', params.purchaseOrderId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function taxRateListQuery(params?: ListTaxRatesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function glAccountListQuery(params?: ListGlAccountsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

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

function cashFlowMappingListQuery(params?: ListCashFlowAccountMappingsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function bankAccountListQuery(params?: ListBankAccountsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function bankStatementListQuery(params?: ListBankStatementsQuery): string {
  const q = new URLSearchParams();
  if (params?.bankAccountId) q.set('bankAccountId', params.bankAccountId);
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

export const customerAdvanceApi = {
  list: (params?: ListCustomerAdvancesQuery) =>
    requestPaged<CustomerAdvanceDto>(`/customer-advances${customerAdvanceListQuery(params)}`),
  get: (id: string) => apiGet<CustomerAdvanceDto>(`/customer-advances/${id}`),
  create: (body: CreateCustomerAdvanceRequest) =>
    apiPost<CustomerAdvanceDto>('/customer-advances', body),
  apply: (id: string, body: ApplyCustomerAdvanceRequest) =>
    apiPost<CustomerAdvanceDto>(`/customer-advances/${id}/apply`, body),
  reverseApplication: (id: string, applicationId: string) =>
    apiPost<CustomerAdvanceDto>(
      `/customer-advances/${id}/applications/${applicationId}/reverse`,
      {},
    ),
  cancel: (id: string) => apiPost<CustomerAdvanceDto>(`/customer-advances/${id}/cancel`, {}),
};

export const vendorAdvanceApi = {
  list: (params?: ListVendorAdvancesQuery) =>
    requestPaged<VendorAdvanceDto>(`/vendor-advances${vendorAdvanceListQuery(params)}`),
  get: (id: string) => apiGet<VendorAdvanceDto>(`/vendor-advances/${id}`),
  create: (body: CreateVendorAdvanceRequest) => apiPost<VendorAdvanceDto>('/vendor-advances', body),
  apply: (id: string, body: ApplyVendorAdvanceRequest) =>
    apiPost<VendorAdvanceDto>(`/vendor-advances/${id}/apply`, body),
  reverseApplication: (id: string, applicationId: string) =>
    apiPost<VendorAdvanceDto>(`/vendor-advances/${id}/applications/${applicationId}/reverse`, {}),
  cancel: (id: string) => apiPost<VendorAdvanceDto>(`/vendor-advances/${id}/cancel`, {}),
};

export const taxRateApi = {
  list: (params?: ListTaxRatesQuery) =>
    requestPaged<TaxRateDto>(`/tax-rates${taxRateListQuery(params)}`),
  create: (body: CreateTaxRateRequest) => apiPost<TaxRateDto>('/tax-rates', body),
  update: (id: string, body: UpdateTaxRateRequest) => apiPut<TaxRateDto>(`/tax-rates/${id}`, body),
  delete: (id: string) => apiDelete(`/tax-rates/${id}`),
};

export const glAccountApi = {
  list: (params?: ListGlAccountsQuery) =>
    requestPaged<GlAccountDto>(`/gl/accounts${glAccountListQuery(params)}`),
  create: (body: CreateGlAccountRequest) => apiPost<GlAccountDto>('/gl/accounts', body),
  update: (id: string, body: UpdateGlAccountRequest) =>
    apiPut<GlAccountDto>(`/gl/accounts/${id}`, body),
  delete: (id: string) => apiDelete(`/gl/accounts/${id}`),
  balances: (params?: GlAccountBalancesQuery) => {
    const q = new URLSearchParams();
    if (params?.asOf) q.set('asOf', params.asOf);
    if (params?.page != null) q.set('page', String(params.page));
    if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
    const s = q.toString();
    return requestPaged<GlAccountBalanceDto>(`/gl/account-balances${s ? `?${s}` : ''}`);
  },
};

export const glJournalApi = {
  list: (params?: ListGlJournalsQuery) =>
    requestPaged<GlJournalDto>(`/gl/journals${glJournalListQuery(params)}`),
  get: (id: string) => apiGet<GlJournalDto>(`/gl/journals/${id}`),
  create: (body: CreateGlJournalRequest) => apiPost<GlJournalDto>('/gl/journals', body),
  update: (id: string, body: UpdateGlJournalRequest) =>
    apiPut<GlJournalDto>(`/gl/journals/${id}`, body),
  delete: (id: string) => apiDelete(`/gl/journals/${id}`),
  post: (id: string) => apiPost<GlJournalDto>(`/gl/journals/${id}/post`, {}),
  submit: (id: string) => apiPost<GlJournalDto>(`/gl/journals/${id}/submit`, {}),
  reverse: (id: string, body: ReverseGlJournalRequest = {}) =>
    apiPost<GlJournalDto>(`/gl/journals/${id}/reverse`, body),
  yearEndClose: (body: YearEndPlCloseRequest) => apiPost<GlJournalDto>('/gl/year-end-close', body),
  monthEndClose: (body: MonthEndPlCloseRequest) =>
    apiPost<GlJournalDto>('/gl/month-end-close', body),
  fxExposure: (params?: { asOf?: string; rates?: FxRevaluationRequest['rates'] }) => {
    const q = new URLSearchParams();
    if (params?.asOf) q.set('asOf', params.asOf);
    if (params?.rates?.length) {
      q.set('rates', JSON.stringify(params.rates));
    }
    const s = q.toString();
    return apiGet<FxExposureDto>(`/gl/fx-exposure${s ? `?${s}` : ''}`);
  },
  fxRevaluation: (body: FxRevaluationRequest) => apiPost<GlJournalDto>('/gl/fx-revaluation', body),
  cashFlow: (params: { from: string; to: string; method?: 'direct' | 'indirect' }) => {
    const q = new URLSearchParams({
      from: params.from,
      to: params.to,
    });
    if (params.method) q.set('method', params.method);
    return apiGet<CashFlowStatementDto>(`/gl/cash-flow?${q.toString()}`);
  },
};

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
    return apiGet<AccountingPeriodDto[]>(`/accounting-periods${s ? `?${s}` : ''}`);
  },
  ensureYear: (body: EnsureAccountingPeriodsYearRequest) =>
    apiPost<AccountingPeriodDto[]>('/accounting-periods/ensure-year', body),
  close: (id: string) => apiPost<AccountingPeriodDto>(`/accounting-periods/${id}/close`, {}),
  reopen: (id: string) => apiPost<AccountingPeriodDto>(`/accounting-periods/${id}/reopen`, {}),
};

export const bankAccountApi = {
  list: (params?: ListBankAccountsQuery) =>
    requestPaged<BankAccountDto>(`/bank-accounts${bankAccountListQuery(params)}`),
  create: (body: CreateBankAccountRequest) => apiPost<BankAccountDto>('/bank-accounts', body),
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

export const bankStatementApi = {
  list: (params?: ListBankStatementsQuery) =>
    requestPaged<BankStatementDto>(`/bank-statements${bankStatementListQuery(params)}`),
  get: (id: string) => apiGet<BankStatementDto>(`/bank-statements/${id}`),
  create: (body: CreateBankStatementRequest) => apiPost<BankStatementDto>('/bank-statements', body),
  update: (id: string, body: UpdateBankStatementRequest) =>
    apiPut<BankStatementDto>(`/bank-statements/${id}`, body),
  delete: (id: string) => apiDelete(`/bank-statements/${id}`),
  import: (id: string, body: ImportBankStatementRequest) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/import`, body),
  matchSuggestions: (id: string, params?: ListBankReconMatchSuggestionsQuery) => {
    const q = new URLSearchParams();
    if (params?.dateWindowDays != null) {
      q.set('dateWindowDays', String(params.dateWindowDays));
    }
    if (params?.feeTolerance != null) {
      q.set('feeTolerance', String(params.feeTolerance));
    }
    const s = q.toString();
    return apiGet<BankReconMatchSuggestionDto[]>(
      `/bank-statements/${id}/match-suggestions${s ? `?${s}` : ''}`,
    );
  },
  confirmMatches: (id: string, body: ConfirmBankReconMatchesRequest) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/confirm-matches`, body),
  match: (id: string, body: MatchBankStatementLineRequest) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/match`, body),
  unmatch: (id: string, lineId: string) =>
    apiPost<BankStatementDto>(`/bank-statements/${id}/unmatch`, { lineId }),
  complete: (id: string) => apiPost<BankStatementDto>(`/bank-statements/${id}/complete`, {}),
  reopen: (id: string) => apiPost<BankStatementDto>(`/bank-statements/${id}/reopen`, {}),
};
