import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import {
  BankStatementStatus,
  GlAccountType,
  GlJournalStatus,
} from '@silky/common';
import type {
  BankAccountDto,
  BankReconCandidateDto,
  BankStatementDto,
  BankStatementLineDto,
  BankStatementLineInput,
  CreateBankAccountRequest,
  CreateBankStatementRequest,
  ImportBankStatementRequest,
  ListBankReconCandidatesQuery,
  MatchBankStatementLineRequest,
  UpdateBankAccountRequest,
  UpdateBankStatementRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  BankStatementEntity,
  BankStatementLineEntity,
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireIsoDate } from './accounting-period.service.js';
import {
  BankStatementCsvError,
  parseBankStatementCsv,
} from './bank-statement-csv.util.js';
import { round4 } from './gl-math.util.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  return trimmed;
}

function requireFiniteNumber(value: unknown, field: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new BadRequestException({ message: 'common.fieldMustBeFinite', args: { field: field } });
  }
  return round4(n);
}

@Injectable()
export class BankReconService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(BankAccountEntity)
    private readonly bankAccounts: Repository<BankAccountEntity>,
    @InjectRepository(BankStatementEntity)
    private readonly statements: Repository<BankStatementEntity>,
    @InjectRepository(BankStatementLineEntity)
    private readonly statementLines: Repository<BankStatementLineEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
  ) {}

  async listBankAccounts(tenantId: string): Promise<BankAccountDto[]> {
    const rows = await this.bankAccounts.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toBankAccountDto(row));
  }

  async createBankAccount(
    tenantId: string,
    input: CreateBankAccountRequest,
  ): Promise<BankAccountDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    const glAccountId = requireTrimmed(input.glAccountId, 'glAccountId');
    await this.assertBankGlAccount(tenantId, glAccountId);
    await this.assertUniqueBankCode(tenantId, code);

    const saved = await this.bankAccounts.save(
      this.bankAccounts.create({
        tenantId,
        code,
        name,
        glAccountId,
        isActive: input.isActive === undefined ? true : Boolean(input.isActive),
      }),
    );
    return this.toBankAccountDto(saved);
  }

  async updateBankAccount(
    tenantId: string,
    id: string,
    input: UpdateBankAccountRequest,
  ): Promise<BankAccountDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.glAccountId === undefined &&
      input.isActive === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const row = await this.bankAccounts.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.bank.accountNotFound');
    }
    if (input.code !== undefined) {
      const code = requireTrimmed(input.code, 'code');
      await this.assertUniqueBankCode(tenantId, code, id);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = requireTrimmed(input.name, 'name');
    }
    if (input.glAccountId !== undefined) {
      const glAccountId = requireTrimmed(input.glAccountId, 'glAccountId');
      await this.assertBankGlAccount(tenantId, glAccountId);
      row.glAccountId = glAccountId;
    }
    if (input.isActive !== undefined) {
      row.isActive = Boolean(input.isActive);
    }
    return this.toBankAccountDto(await this.bankAccounts.save(row));
  }

  async deleteBankAccount(tenantId: string, id: string): Promise<void> {
    const row = await this.bankAccounts.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.bank.accountNotFound');
    }
    const used = await this.statements.findOne({
      where: { tenantId, bankAccountId: id },
    });
    if (used) {
      throw new BadRequestException('finance.bank.cannotDeleteAccountWithStatements');
    }
    await this.bankAccounts.remove(row);
  }

  async listStatements(
    tenantId: string,
    bankAccountId?: string,
  ): Promise<BankStatementDto[]> {
    const where: { tenantId: string; bankAccountId?: string } = { tenantId };
    if (bankAccountId) {
      where.bankAccountId = bankAccountId;
    }
    const rows = await this.statements.find({
      where,
      order: { statementDate: 'DESC', createdAt: 'DESC' },
    });
    return Promise.all(rows.map((row) => this.toStatementDto(row)));
  }

  async getStatement(tenantId: string, id: string): Promise<BankStatementDto> {
    const row = await this.statements.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.bank.statementNotFound');
    }
    return this.toStatementDto(row);
  }

  async createStatement(
    tenantId: string,
    input: CreateBankStatementRequest,
  ): Promise<BankStatementDto> {
    const bankAccountId = requireTrimmed(input.bankAccountId, 'bankAccountId');
    await this.requireBankAccount(tenantId, bankAccountId);
    const statementDate = requireIsoDate(input.statementDate, 'statementDate');
    const openingBalance = requireFiniteNumber(
      input.openingBalance,
      'openingBalance',
    );
    const closingBalance = requireFiniteNumber(
      input.closingBalance,
      'closingBalance',
    );
    const lines = this.normalizeStatementLines(input.lines ?? []);

    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const saved = await statements.save(
        statements.create({
          tenantId,
          bankAccountId,
          statementDate,
          openingBalance: String(openingBalance),
          closingBalance: String(closingBalance),
          status: BankStatementStatus.DRAFT,
          reconciledAt: null,
        }),
      );
      if (lines.length > 0) {
        await statementLines.save(
          lines.map((line) =>
            statementLines.create({
              tenantId,
              statementId: saved.id,
              txnDate: line.txnDate,
              amount: String(line.amount),
              memo: line.memo,
              matchedJournalLineId: null,
            }),
          ),
        );
      }
      return this.toStatementDto(saved, statementLines);
    });
  }

  async updateStatement(
    tenantId: string,
    id: string,
    input: UpdateBankStatementRequest,
  ): Promise<BankStatementDto> {
    if (
      input.statementDate === undefined &&
      input.openingBalance === undefined &&
      input.closingBalance === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const row = await findOneForUpdate(manager, statements, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(row);

      if (input.statementDate !== undefined) {
        row.statementDate = requireIsoDate(input.statementDate, 'statementDate');
      }
      if (input.openingBalance !== undefined) {
        row.openingBalance = String(
          requireFiniteNumber(input.openingBalance, 'openingBalance'),
        );
      }
      if (input.closingBalance !== undefined) {
        row.closingBalance = String(
          requireFiniteNumber(input.closingBalance, 'closingBalance'),
        );
      }
      if (input.lines !== undefined) {
        const lines = this.normalizeStatementLines(input.lines);
        await statementLines.delete({ statementId: row.id, tenantId });
        if (lines.length > 0) {
          await statementLines.save(
            lines.map((line) =>
              statementLines.create({
                tenantId,
                statementId: row.id,
                txnDate: line.txnDate,
                amount: String(line.amount),
                memo: line.memo,
                matchedJournalLineId: null,
              }),
            ),
          );
        }
      }

      const saved = await statements.save(row);
      return this.toStatementDto(saved, statementLines);
    });
  }

  async deleteStatement(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const row = await findOneForUpdate(manager, statements, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(row);
      await statementLines.delete({ statementId: row.id, tenantId });
      await statements.remove(row);
    });
  }

  /**
   * Append CSV rows (header txnDate,amount,memo) to a DRAFT statement.
   */
  async importLines(
    tenantId: string,
    statementId: string,
    input: ImportBankStatementRequest,
  ): Promise<BankStatementDto> {
    let parsed;
    try {
      parsed = parseBankStatementCsv(input.csv);
    } catch (err) {
      if (err instanceof BankStatementCsvError) {
        try {
          const parsed = JSON.parse(err.message) as {
            message?: string;
            args?: Record<string, string | number>;
          };
          if (parsed && typeof parsed.message === 'string') {
            throw new BadRequestException({
              message: parsed.message,
              args: parsed.args,
            });
          }
        } catch (inner) {
          if (inner instanceof BadRequestException) throw inner;
        }
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const statement = await findOneForUpdate(manager, statements, {
        id: statementId,
        tenantId,
      });
      if (!statement) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(statement);

      await statementLines.save(
        parsed.map((line) =>
          statementLines.create({
            tenantId,
            statementId: statement.id,
            txnDate: line.txnDate,
            amount: String(line.amount),
            memo: line.memo,
            matchedJournalLineId: null,
          }),
        ),
      );
      return this.toStatementDto(statement, statementLines);
    });
  }

  async listCandidates(
    tenantId: string,
    bankAccountId: string,
    query: ListBankReconCandidatesQuery = {},
  ): Promise<BankReconCandidateDto[]> {
    const account = await this.requireBankAccount(tenantId, bankAccountId);
    const matchedAbsByJl = await this.matchedAbsByJournalLineId(tenantId);

    const qb = this.journalLines
      .createQueryBuilder('line')
      .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.accountId = :accountId', {
        accountId: account.glAccountId,
      })
      .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
      .orderBy('j.entryDate', 'ASC')
      .addOrderBy('line.createdAt', 'ASC');

    if (query.from) {
      qb.andWhere('j.entryDate >= :from', {
        from: requireIsoDate(query.from, 'from'),
      });
    }
    if (query.to) {
      qb.andWhere('j.entryDate <= :to', {
        to: requireIsoDate(query.to, 'to'),
      });
    }

    const lines = await qb.getMany();
    const journalIds = [...new Set(lines.map((line) => line.journalId))];
    const journals =
      journalIds.length === 0
        ? []
        : await this.journals.find({
            where: { tenantId, id: In(journalIds) },
          });
    const journalMap = new Map(journals.map((row) => [row.id, row]));

    const out: BankReconCandidateDto[] = [];
    for (const line of lines) {
      const journal = journalMap.get(line.journalId);
      if (!journal) continue;
      const debit = Number(line.debit);
      const credit = Number(line.credit);
      const signedAmount = round4(debit - credit);
      const lineAbs = round4(Math.abs(signedAmount));
      if (lineAbs < 1e-9) continue;
      const matchedAmount = round4(matchedAbsByJl.get(line.id) ?? 0);
      const openAbs = round4(lineAbs - matchedAmount);
      if (openAbs < 1e-9) continue;
      const openAmount =
        signedAmount >= 0 ? openAbs : round4(-openAbs);
      out.push({
        journalLineId: line.id,
        journalId: journal.id,
        journalNumber: journal.number,
        entryDate: journal.entryDate,
        accountId: line.accountId,
        debit,
        credit,
        memo: line.memo,
        signedAmount,
        matchedAmount,
        openAmount,
      });
    }
    return out;
  }

  async matchLine(
    tenantId: string,
    statementId: string,
    input: MatchBankStatementLineRequest,
  ): Promise<BankStatementDto> {
    const lineId = requireTrimmed(input.lineId, 'lineId');
    const journalLineId = requireTrimmed(input.journalLineId, 'journalLineId');

    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const bankAccounts = manager.getRepository(BankAccountEntity);
      const journalLines = manager.getRepository(GlJournalLineEntity);
      const journals = manager.getRepository(GlJournalEntity);

      const statement = await findOneForUpdate(manager, statements, {
        id: statementId,
        tenantId,
      });
      if (!statement) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(statement);

      const line = await findOneForUpdate(manager, statementLines, {
        id: lineId,
        tenantId,
        statementId,
      });
      if (!line) {
        throw new NotFoundException('finance.bank.lineNotFound');
      }
      if (line.matchedJournalLineId) {
        throw new BadRequestException('finance.bank.lineAlreadyMatched');
      }

      const bankAccount = await bankAccounts.findOne({
        where: { id: statement.bankAccountId, tenantId },
      });
      if (!bankAccount) {
        throw new NotFoundException('finance.bank.accountNotFound');
      }

      // Lock journal line after statement/line so concurrent matches serialize on Postgres.
      const journalLine = await findOneForUpdate(manager, journalLines, {
        id: journalLineId,
        tenantId,
      });
      if (!journalLine) {
        throw new NotFoundException('finance.bank.journalLineNotFound');
      }
      if (journalLine.accountId !== bankAccount.glAccountId) {
        throw new BadRequestException(
          'finance.bank.journalLineAccountMismatch',
        );
      }

      const journal = await journals.findOne({
        where: { id: journalLine.journalId, tenantId },
      });
      if (!journal || journal.status !== GlJournalStatus.POSTED) {
        throw new BadRequestException('finance.bank.journalLineMustBePosted');
      }

      const lineAmount = Number(line.amount);
      if (Math.abs(lineAmount) < 1e-9) {
        throw new BadRequestException('finance.bank.lineAmountCannotBeZero');
      }

      const debit = Number(journalLine.debit);
      const credit = Number(journalLine.credit);
      if (debit > 1e-9 && credit > 1e-9) {
        throw new BadRequestException(
          'finance.bank.journalLineDebitOrCreditOnly',
        );
      }
      const jlSigned = round4(debit - credit);
      const jlAbs = round4(Math.abs(jlSigned));
      if (jlAbs < 1e-9) {
        throw new BadRequestException('finance.bank.journalLineAmountCannotBeZero');
      }

      const alreadyMatchedRows = await statementLines.find({
        where: { tenantId, matchedJournalLineId: journalLineId },
      });
      const alreadyMatchedAbs = round4(
        alreadyMatchedRows.reduce(
          (sum, row) => sum + Math.abs(Number(row.amount)),
          0,
        ),
      );
      const openAbs = round4(jlAbs - alreadyMatchedAbs);
      if (openAbs < 1e-9) {
        throw new BadRequestException('finance.bank.journalLineFullyMatched');
      }

      let matchAmount: number;
      if (input.amount === undefined) {
        const cappedAbs = Math.min(Math.abs(lineAmount), openAbs);
        matchAmount = lineAmount > 0 ? cappedAbs : -cappedAbs;
      } else {
        matchAmount = requireFiniteNumber(input.amount, 'amount');
      }
      if (Math.abs(matchAmount) < 1e-9) {
        throw new BadRequestException('finance.bank.matchAmountCannotBeZero');
      }
      if (Math.sign(matchAmount) !== Math.sign(lineAmount)) {
        throw new BadRequestException(
          'finance.bank.matchAmountSameSign',
        );
      }
      if (Math.abs(matchAmount) - Math.abs(lineAmount) > 1e-9) {
        throw new BadRequestException(
          'finance.bank.matchExceedsLineAmount',
        );
      }
      matchAmount = round4(matchAmount);

      if (matchAmount > 0) {
        if (!(jlSigned > 0) || credit > 1e-9) {
          throw new BadRequestException(
            'finance.bank.inflowRequiresDebitOpen',
          );
        }
      } else if (!(jlSigned < 0) || debit > 1e-9) {
        throw new BadRequestException(
          'finance.bank.outflowRequiresCreditOpen',
        );
      }
      if (Math.abs(matchAmount) - openAbs > 1e-9) {
        throw new BadRequestException(
          'finance.bank.matchExceedsJournalOpen',
        );
      }

      const remainder = round4(lineAmount - matchAmount);
      if (Math.abs(remainder) > 1e-9) {
        line.amount = String(matchAmount);
        await statementLines.save(
          statementLines.create({
            tenantId,
            statementId: statement.id,
            txnDate: line.txnDate,
            amount: String(remainder),
            memo: line.memo,
            matchedJournalLineId: null,
          }),
        );
      }

      line.matchedJournalLineId = journalLineId;
      await statementLines.save(line);
      return this.toStatementDto(statement, statementLines);
    });
  }

  async unmatchLine(
    tenantId: string,
    statementId: string,
    lineId: string,
  ): Promise<BankStatementDto> {
    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const statement = await findOneForUpdate(manager, statements, {
        id: statementId,
        tenantId,
      });
      if (!statement) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(statement);

      const line = await findOneForUpdate(manager, statementLines, {
        id: lineId,
        tenantId,
        statementId,
      });
      if (!line) {
        throw new NotFoundException('finance.bank.lineNotFound');
      }
      if (!line.matchedJournalLineId) {
        throw new BadRequestException('finance.bank.lineNotMatched');
      }
      line.matchedJournalLineId = null;
      await statementLines.save(line);
      return this.toStatementDto(statement, statementLines);
    });
  }

  async completeStatement(
    tenantId: string,
    statementId: string,
  ): Promise<BankStatementDto> {
    return this.dataSource.transaction(async (manager) => {
      const statements = manager.getRepository(BankStatementEntity);
      const statementLines = manager.getRepository(BankStatementLineEntity);
      const journalLines = manager.getRepository(GlJournalLineEntity);

      const statement = await findOneForUpdate(manager, statements, {
        id: statementId,
        tenantId,
      });
      if (!statement) {
        throw new NotFoundException('finance.bank.statementNotFound');
      }
      this.assertDraft(statement);

      const lines = await statementLines.find({
        where: { statementId: statement.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      if (lines.length === 0) {
        throw new BadRequestException('finance.bank.statementHasNoLines');
      }
      if (lines.some((line) => !line.matchedJournalLineId)) {
        throw new BadRequestException('finance.bank.allLinesMustBeMatched');
      }

      const opening = Number(statement.openingBalance);
      const closing = Number(statement.closingBalance);
      const sumLines = round4(
        lines.reduce((sum, line) => sum + Number(line.amount), 0),
      );
      const expectedClosing = round4(opening + sumLines);
      if (Math.abs(expectedClosing - closing) > 1e-9) {
        throw new BadRequestException({ message: 'finance.bank.openingPlusLinesMismatch', args: { expectedClosing, closing } });
      }

      const claimedByJl = new Map<string, number>();
      for (const line of lines) {
        const jlId = line.matchedJournalLineId!;
        claimedByJl.set(
          jlId,
          round4((claimedByJl.get(jlId) ?? 0) + Number(line.amount)),
        );
      }

      let matchedNet = 0;
      for (const [jlId, claimed] of claimedByJl) {
        const jl = await journalLines.findOne({
          where: { id: jlId, tenantId },
        });
        if (!jl) {
          throw new BadRequestException({ message: 'finance.bank.matchedJournalLineNotFound', args: { journalLineId: jlId } });
        }
        const jlSigned = round4(Number(jl.debit) - Number(jl.credit));
        if (Math.sign(claimed) !== Math.sign(jlSigned) && Math.abs(claimed) > 1e-9) {
          throw new BadRequestException({ message: 'finance.bank.matchedAmountsWrongSign', args: { journalLineId: jlId } });
        }
        const globalRows = await statementLines.find({
          where: { tenantId, matchedJournalLineId: jlId },
        });
        const globalMatchedAbs = round4(
          globalRows.reduce((sum, row) => sum + Math.abs(Number(row.amount)), 0),
        );
        if (globalMatchedAbs - Math.abs(jlSigned) > 1e-9) {
          throw new BadRequestException({ message: 'finance.bank.matchedAmountsExceed', args: { journalLineId: jlId } });
        }
        matchedNet = round4(matchedNet + claimed);
      }
      if (Math.abs(matchedNet - sumLines) > 1e-9) {
        throw new BadRequestException({ message: 'finance.bank.matchedNetMismatch', args: { matchedNet, sumLines } });
      }

      statement.status = BankStatementStatus.RECONCILED;
      statement.reconciledAt = new Date();
      const saved = await statements.save(statement);
      return this.toStatementDto(saved, statementLines, lines);
    });
  }

  private assertDraft(row: BankStatementEntity): void {
    if (row.status !== BankStatementStatus.DRAFT) {
      throw new BadRequestException({ message: 'finance.bank.cannotModifyStatementStatus', args: { status: row.status } });
    }
  }

  private normalizeStatementLines(
    lines: BankStatementLineInput[],
  ): Array<{ txnDate: string; amount: number; memo: string | null }> {
    if (!Array.isArray(lines)) {
      throw new BadRequestException('finance.bank.linesMustBeArray');
    }
    return lines.map((line, index) => {
      const label = `lines[${index}]`;
      const amount = requireFiniteNumber(line.amount, `${label}.amount`);
      if (Math.abs(amount) < 1e-9) {
        throw new BadRequestException({ message: 'finance.bank.indexedAmountCannotBeZero', args: { label: label } });
      }
      const memoRaw = line.memo?.trim();
      return {
        txnDate: requireIsoDate(line.txnDate, `${label}.txnDate`),
        amount,
        memo: memoRaw ? memoRaw.slice(0, 500) : null,
      };
    });
  }

  private async requireBankAccount(
    tenantId: string,
    id: string,
  ): Promise<BankAccountEntity> {
    const row = await this.bankAccounts.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.bank.accountNotFound');
    }
    return row;
  }

  private async assertBankGlAccount(
    tenantId: string,
    glAccountId: string,
  ): Promise<void> {
    const account = await this.accounts.findOne({
      where: { id: glAccountId, tenantId },
    });
    if (!account) {
      throw new BadRequestException('finance.coa.notFound');
    }
    if (account.type !== GlAccountType.ASSET) {
      throw new BadRequestException('finance.bank.glMustBeAsset');
    }
    if (!account.isPostable) {
      throw new BadRequestException('finance.bank.glMustBePostable');
    }
  }

  private async assertUniqueBankCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.bankAccounts.findOne({
      where: { tenantId, code },
    });
    if (existing && existing.id !== excludeId) {
      throw new BadRequestException({ message: 'finance.bank.accountCodeExists', args: { code: code } });
    }
  }

  /** Absolute matched amounts keyed by journal line id (tenant-wide). */
  private async matchedAbsByJournalLineId(
    tenantId: string,
  ): Promise<Map<string, number>> {
    const rows = await this.statementLines.find({
      where: { tenantId, matchedJournalLineId: Not(IsNull()) },
      select: ['matchedJournalLineId', 'amount'],
    });
    const out = new Map<string, number>();
    for (const row of rows) {
      const id = row.matchedJournalLineId;
      if (!id) continue;
      out.set(id, round4((out.get(id) ?? 0) + Math.abs(Number(row.amount))));
    }
    return out;
  }

  private toBankAccountDto(row: BankAccountEntity): BankAccountDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      glAccountId: row.glAccountId,
      isActive: row.isActive,
    };
  }

  private async toStatementDto(
    row: BankStatementEntity,
    linesRepo?: Repository<BankStatementLineEntity>,
    lines?: BankStatementLineEntity[],
  ): Promise<BankStatementDto> {
    const lineRows =
      lines ??
      (await (linesRepo ?? this.statementLines).find({
        where: { statementId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      bankAccountId: row.bankAccountId,
      statementDate: row.statementDate,
      openingBalance: Number(row.openingBalance),
      closingBalance: Number(row.closingBalance),
      status: row.status,
      reconciledAt: row.reconciledAt?.toISOString() ?? null,
      lines: lineRows.map((line) => this.toLineDto(line)),
    };
  }

  private toLineDto(line: BankStatementLineEntity): BankStatementLineDto {
    return {
      id: line.id,
      txnDate: line.txnDate,
      amount: Number(line.amount),
      memo: line.memo,
      matchedJournalLineId: line.matchedJournalLineId,
    };
  }
}
