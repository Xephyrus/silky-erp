import type { BankStatementStatus } from '@silky/common';
import type { PageQuery, TenantScoped } from './common.js';

export interface BankAccountDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  glAccountId: string;
  currency: string;
  isActive: boolean;
}

export type ListBankAccountsQuery = PageQuery;

export interface CreateBankAccountRequest {
  code: string;
  name: string;
  glAccountId: string;
  currency?: string;
  isActive?: boolean;
}

export interface UpdateBankAccountRequest {
  code?: string;
  name?: string;
  glAccountId?: string;
  currency?: string;
  isActive?: boolean;
}

export interface BankStatementLineDto {
  id: string;
  txnDate: string;
  amount: number;
  memo: string | null;
  matchedJournalLineId: string | null;
}

export interface BankStatementDto extends TenantScoped {
  id: string;
  bankAccountId: string;
  statementDate: string;
  openingBalance: number;
  closingBalance: number;
  status: BankStatementStatus;
  reconciledAt: string | null;
  lines: BankStatementLineDto[];
}

export interface BankStatementLineInput {
  txnDate: string;
  amount: number;
  memo?: string;
}

export interface CreateBankStatementRequest {
  bankAccountId: string;
  statementDate: string;
  openingBalance: number;
  closingBalance: number;
  lines?: BankStatementLineInput[];
}

export interface ListBankStatementsQuery extends PageQuery {
  bankAccountId?: string;
}

export interface UpdateBankStatementRequest {
  statementDate?: string;
  openingBalance?: number;
  closingBalance?: number;
  lines?: BankStatementLineInput[];
}

export interface MatchBankStatementLineRequest {
  lineId: string;
  journalLineId: string;
  /**
   * Optional signed match amount (same sign as the bank line).
   * When omitted, matches the full line amount (capped by journal openAmount).
   * When |amount| < |line.amount|, the bank line is split into a matched
   * portion and an unmatched remainder.
   * Journal lines may be partially consumed across multiple bank lines
   * until matched amounts sum to the journal line amount.
   */
  amount?: number;
}

/** Bank statement text import dialect. Default `auto`. */
export type BankStatementImportFormat = 'auto' | 'signed' | 'debit_credit';

export interface ImportBankStatementRequest {
  /**
   * CSV/TSV text. Headers may use EN/ZH aliases.
   * `signed`: date + signed amount (+in / −out).
   * `debit_credit`: date + debit/credit (amount = credit − debit).
   * `auto`: detect from headers.
   */
  csv: string;
  format?: BankStatementImportFormat;
}

export interface UnmatchBankStatementLineRequest {
  lineId: string;
}

export interface BankReconCandidateDto {
  journalLineId: string;
  journalId: string;
  journalNumber: string;
  entryDate: string;
  accountId: string;
  debit: number;
  credit: number;
  memo: string | null;
  /** Signed amount: debit positive, credit negative. */
  signedAmount: number;
  /** Absolute amount already matched on bank statement lines. */
  matchedAmount: number;
  /** Remaining signed open amount (same sign as signedAmount). */
  openAmount: number;
}

export interface ListBankReconCandidatesQuery {
  from?: string;
  to?: string;
}

export type BankReconSuggestionKind = 'EXACT' | 'UNDER' | 'OVER';

export interface BankReconMatchSuggestionDto {
  lineId: string;
  journalLineId: string;
  journalNumber: string;
  entryDate: string;
  /**
   * Signed match amount: bank line for EXACT/UNDER; journal open for OVER
   * (confirm with this amount splits the bank remainder).
   */
  amount: number;
  /** Absolute |txnDate − entryDate| in calendar days. */
  dayDelta: number;
  kind: BankReconSuggestionKind;
  /** Absolute |bank − open|; 0 for EXACT. */
  feeDelta: number;
}

export interface ListBankReconMatchSuggestionsQuery {
  /** Inclusive date window; default 3. */
  dateWindowDays?: number;
  /** Absolute fee/amount tolerance; default 0 (exact only). */
  feeTolerance?: number;
}

export interface ConfirmBankReconMatchItem {
  lineId: string;
  journalLineId: string;
  /** Optional signed match amount (OVER fee tips / manual partial). */
  amount?: number;
}

export interface ConfirmBankReconMatchesRequest {
  matches: ConfirmBankReconMatchItem[];
}
