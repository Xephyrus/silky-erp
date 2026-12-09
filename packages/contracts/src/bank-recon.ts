import type { BankStatementStatus } from '@silky/common';
import type { TenantScoped } from './common.js';

export interface BankAccountDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  glAccountId: string;
  isActive: boolean;
}

export interface CreateBankAccountRequest {
  code: string;
  name: string;
  glAccountId: string;
  isActive?: boolean;
}

export interface UpdateBankAccountRequest {
  code?: string;
  name?: string;
  glAccountId?: string;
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

export interface ImportBankStatementRequest {
  /** CSV text with header txnDate,amount,memo (inflow +, outflow −). */
  csv: string;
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
