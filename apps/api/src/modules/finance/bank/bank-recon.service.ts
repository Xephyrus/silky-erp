import { Injectable } from '@nestjs/common';
import type {
  BankAccountDto,
  BankReconCandidateDto,
  BankReconMatchSuggestionDto,
  BankStatementDto,
  ConfirmBankReconMatchesRequest,
  CreateBankAccountRequest,
  CreateBankStatementRequest,
  ImportBankStatementRequest,
  ListBankAccountsQuery,
  ListBankReconCandidatesQuery,
  ListBankReconMatchSuggestionsQuery,
  ListBankStatementsQuery,
  MatchBankStatementLineRequest,
  Paginated,
  UpdateBankAccountRequest,
  UpdateBankStatementRequest,
} from '@silky/contracts';
import { BankAccountService } from './bank-account.service.js';
import { BankStatementService } from './bank-statement.service.js';

@Injectable()
export class BankReconService {
  constructor(
    private readonly accounts: BankAccountService,
    private readonly statements: BankStatementService,
  ) {}

  listBankAccounts(
    tenantId: string,
    query: ListBankAccountsQuery = {},
  ): Promise<Paginated<BankAccountDto>> {
    return this.accounts.listBankAccounts(tenantId, query);
  }

  createBankAccount(
    tenantId: string,
    input: CreateBankAccountRequest,
  ): Promise<BankAccountDto> {
    return this.accounts.createBankAccount(tenantId, input);
  }

  updateBankAccount(
    tenantId: string,
    id: string,
    input: UpdateBankAccountRequest,
  ): Promise<BankAccountDto> {
    return this.accounts.updateBankAccount(tenantId, id, input);
  }

  deleteBankAccount(tenantId: string, id: string): Promise<void> {
    return this.accounts.deleteBankAccount(tenantId, id);
  }

  listStatements(
    tenantId: string,
    query: ListBankStatementsQuery = {},
  ): Promise<Paginated<BankStatementDto>> {
    return this.statements.listStatements(tenantId, query);
  }

  getStatement(tenantId: string, id: string): Promise<BankStatementDto> {
    return this.statements.getStatement(tenantId, id);
  }

  createStatement(
    tenantId: string,
    input: CreateBankStatementRequest,
  ): Promise<BankStatementDto> {
    return this.statements.createStatement(tenantId, input);
  }

  updateStatement(
    tenantId: string,
    id: string,
    input: UpdateBankStatementRequest,
  ): Promise<BankStatementDto> {
    return this.statements.updateStatement(tenantId, id, input);
  }

  deleteStatement(tenantId: string, id: string): Promise<void> {
    return this.statements.deleteStatement(tenantId, id);
  }

  importLines(
    tenantId: string,
    statementId: string,
    input: ImportBankStatementRequest,
  ): Promise<BankStatementDto> {
    return this.statements.importLines(tenantId, statementId, input);
  }

  listCandidates(
    tenantId: string,
    bankAccountId: string,
    query: ListBankReconCandidatesQuery = {},
  ): Promise<BankReconCandidateDto[]> {
    return this.statements.listCandidates(tenantId, bankAccountId, query);
  }

  listMatchSuggestions(
    tenantId: string,
    statementId: string,
    query: ListBankReconMatchSuggestionsQuery = {},
  ): Promise<BankReconMatchSuggestionDto[]> {
    return this.statements.listMatchSuggestions(tenantId, statementId, query);
  }

  confirmMatches(
    tenantId: string,
    statementId: string,
    input: ConfirmBankReconMatchesRequest,
  ): Promise<BankStatementDto> {
    return this.statements.confirmMatches(tenantId, statementId, input);
  }

  matchLine(
    tenantId: string,
    statementId: string,
    input: MatchBankStatementLineRequest,
  ): Promise<BankStatementDto> {
    return this.statements.matchLine(tenantId, statementId, input);
  }

  unmatchLine(
    tenantId: string,
    statementId: string,
    lineId: string,
  ): Promise<BankStatementDto> {
    return this.statements.unmatchLine(tenantId, statementId, lineId);
  }

  reopenStatement(
    tenantId: string,
    statementId: string,
  ): Promise<BankStatementDto> {
    return this.statements.reopenStatement(tenantId, statementId);
  }

  completeStatement(
    tenantId: string,
    statementId: string,
  ): Promise<BankStatementDto> {
    return this.statements.completeStatement(tenantId, statementId);
  }
}
