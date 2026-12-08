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
}

export interface ListBankReconCandidatesQuery {
  from?: string;
  to?: string;
}
