import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  BankStatementStatus,
  DEFAULT_PAGE_SIZE,
  GlJournalStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  BankReconCandidateDto,
  BankReconMatchSuggestionDto,
  BankStatementDto,
  BankStatementLineDto,
  BankStatementLineInput,
  ConfirmBankReconMatchesRequest,
  CreateBankStatementRequest,
  ImportBankStatementRequest,
  ListBankReconCandidatesQuery,
  ListBankReconMatchSuggestionsQuery,
  ListBankStatementsQuery,
  MatchBankStatementLineRequest,
  Paginated,
  UpdateBankStatementRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  BankStatementEntity,
  BankStatementLineEntity,
  GlJournalEntity,
  GlJournalLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { requireIsoDate } from '../periods/accounting-period.service.js';
import { BankAccountService } from './bank-account.service.js';
import {
  BankStatementCsvError,
  parseBankStatementImport,
  type BankStatementImportFormat,
} from './bank-statement-csv.util.js';
import { round4 } from '../gl/gl-math.util.js';
import {
  requireFiniteNumber,
  requireTrimmed,
  shiftIsoDate,
  suggestBankReconMatches,
} from './bank-recon.util.js';

@Injectable()
export class BankStatementService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly bankAccounts: BankAccountService,
    @InjectRepository(BankStatementEntity)
    private readonly statements: Repository<BankStatementEntity>,
    @InjectRepository(BankStatementLineEntity)
    private readonly statementLines: Repository<BankStatementLineEntity>,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
  ) {}
  async listStatements(
    tenantId: string,
    query: ListBankStatementsQuery = {},
  ): Promise<Paginated<BankStatementDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const where: { tenantId: string; bankAccountId?: string } = { tenantId };
    if (query.bankAccountId) {
      where.bankAccountId = query.bankAccountId;
    }
    const [rows, total] = await this.statements.findAndCount({
      where,
      order: { statementDate: 'DESC', createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const statementIds = rows.map((row) => row.id);
    const allLines =
      statementIds.length === 0
        ? []
        : await this.statementLines.find({
            where: { tenantId, statementId: In(statementIds) },
            order: { createdAt: 'ASC' },
          });
    const linesByStatementId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByStatementId.get(line.statementId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByStatementId.set(line.statementId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toStatementDto(row, undefined, linesByStatementId.get(row.id) ?? [])),
    );
    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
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
    await this.bankAccounts.requireBankAccount(tenantId, bankAccountId);
    const statementDate = requireIsoDate(input.statementDate, 'statementDate');
    const openingBalance = requireFiniteNumber(input.openingBalance, 'openingBalance');
    const closingBalance = requireFiniteNumber(input.closingBalance, 'closingBalance');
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
        row.openingBalance = String(requireFiniteNumber(input.openingBalance, 'openingBalance'));
      }
      if (input.closingBalance !== undefined) {
        row.closingBalance = String(requireFiniteNumber(input.closingBalance, 'closingBalance'));
      }
      if (input.lines !== undefined) {
        const existing = await statementLines.find({
          where: { statementId: row.id, tenantId },
        });
        if (existing.some((line) => line.matchedJournalLineId)) {
          throw new BadRequestException('finance.bank.cannotReplaceMatchedLines');
        }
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
   * Append CSV/TSV rows to a DRAFT statement (multi-format; see import util).
   */
  async importLines(
    tenantId: string,
    statementId: string,
    input: ImportBankStatementRequest,
  ): Promise<BankStatementDto> {
    const formatRaw = (input.format ?? 'auto').toString().trim().toLowerCase();
    const format: BankStatementImportFormat =
      formatRaw === 'signed' || formatRaw === 'debit_credit'
        ? formatRaw
        : formatRaw === 'auto' || formatRaw === ''
          ? 'auto'
          : (() => {
              throw new BadRequestException('finance.bank.csvFormatUnsupported');
            })();

    let parsed;
    try {
      parsed = parseBankStatementImport(input.csv, format);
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

      const existing = await statementLines.find({
        where: { statementId: statement.id, tenantId },
      });
      const existingByFingerprint = new Map<string, number>();
      for (const line of existing) {
        const key = this.statementLineFingerprint(line.txnDate, Number(line.amount), line.memo);
        existingByFingerprint.set(key, (existingByFingerprint.get(key) ?? 0) + 1);
      }
      const toCreate = parsed.filter((line) => {
        const key = this.statementLineFingerprint(line.txnDate, line.amount, line.memo);
        const remaining = existingByFingerprint.get(key) ?? 0;
        if (remaining > 0) {
          existingByFingerprint.set(key, remaining - 1);
          return false;
        }
        return true;
      });

      await statementLines.save(
        toCreate.map((line) =>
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
    const account = await this.bankAccounts.requireBankAccount(tenantId, bankAccountId);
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
    const reversalRows =
      journalIds.length === 0
        ? []
        : await this.journals.find({
            where: {
              tenantId,
              status: GlJournalStatus.POSTED,
              reversesJournalId: In(journalIds),
            },
            select: ['reversesJournalId'],
          });
    const reversedOriginalIds = new Set(
      reversalRows.map((row) => row.reversesJournalId).filter((id): id is string => Boolean(id)),
    );
    const journalMap = new Map(journals.map((row) => [row.id, row]));

    const out: BankReconCandidateDto[] = [];
    for (const line of lines) {
      const journal = journalMap.get(line.journalId);
      if (!journal) continue;
      // A reversed entry (and its reversal journal) no longer represents an
      // open bank movement and must not be offered for manual/auto matching.
      if (journal.reversesJournalId || reversedOriginalIds.has(journal.id)) continue;
      const debit = Number(line.debit);
      const credit = Number(line.credit);
      const signedAmount = round4(debit - credit);
      const lineAbs = round4(Math.abs(signedAmount));
      if (lineAbs < 1e-9) continue;
      const matchedAmount = round4(matchedAbsByJl.get(line.id) ?? 0);
      const openAbs = round4(lineAbs - matchedAmount);
      if (openAbs < 1e-9) continue;
      const openAmount = signedAmount >= 0 ? openAbs : round4(-openAbs);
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

  async listMatchSuggestions(
    tenantId: string,
    statementId: string,
    query: ListBankReconMatchSuggestionsQuery = {},
  ): Promise<BankReconMatchSuggestionDto[]> {
    const statement = await this.statements.findOne({
      where: { id: statementId, tenantId },
    });
    if (!statement) {
      throw new NotFoundException('finance.bank.statementNotFound');
    }
    this.assertDraft(statement);

    const lines = await this.statementLines.find({
      where: { tenantId, statementId },
      order: { createdAt: 'ASC' },
    });
    const unmatched = lines.filter((line) => !line.matchedJournalLineId);
    if (unmatched.length === 0) return [];

    const rawWindow = query.dateWindowDays;
    const dateWindowDays =
      rawWindow === undefined || !Number.isFinite(Number(rawWindow))
        ? 3
        : Math.max(0, Math.floor(Number(rawWindow)));

    const rawTol = query.feeTolerance;
    const feeTolerance =
      rawTol === undefined || !Number.isFinite(Number(rawTol))
        ? 0
        : Math.max(0, Number(rawTol));
    if (feeTolerance > 1e12) {
      throw new BadRequestException('finance.bank.feeToleranceTooLarge');
    }

    const txnDates = unmatched.map((line) => line.txnDate.slice(0, 10)).sort();
    const from = shiftIsoDate(txnDates[0]!, -dateWindowDays);
    const to = shiftIsoDate(txnDates[txnDates.length - 1]!, dateWindowDays);

    const candidates = await this.listCandidates(tenantId, statement.bankAccountId, { from, to });

    const suggested = suggestBankReconMatches(
      unmatched.map((line) => ({
        id: line.id,
        txnDate: line.txnDate,
        amount: Number(line.amount),
        matchedJournalLineId: line.matchedJournalLineId,
      })),
      candidates.map((row) => ({
        journalLineId: row.journalLineId,
        entryDate: row.entryDate,
        openAmount: row.openAmount,
      })),
      { dateWindowDays, feeTolerance },
    );

    const candidateById = new Map(candidates.map((row) => [row.journalLineId, row]));
    return suggested.map((row) => {
      const cand = candidateById.get(row.journalLineId);
      return {
        lineId: row.lineId,
        journalLineId: row.journalLineId,
        journalNumber: cand?.journalNumber ?? '',
        entryDate: cand?.entryDate ?? '',
        amount: row.amount,
        dayDelta: row.dayDelta,
        kind: row.kind,
        feeDelta: row.feeDelta,
      };
    });
  }

  async confirmMatches(
    tenantId: string,
    statementId: string,
    input: ConfirmBankReconMatchesRequest,
  ): Promise<BankStatementDto> {
    if (!Array.isArray(input.matches) || input.matches.length === 0) {
      throw new BadRequestException('finance.bank.confirmMatchesRequired');
    }

    const pairs = input.matches.map((row, index) => {
      const pair: {
        lineId: string;
        journalLineId: string;
        amount?: number;
      } = {
        lineId: requireTrimmed(row?.lineId, `matches[${index}].lineId`),
        journalLineId: requireTrimmed(row?.journalLineId, `matches[${index}].journalLineId`),
      };
      if (row?.amount !== undefined && row?.amount !== null) {
        pair.amount = requireFiniteNumber(row.amount, `matches[${index}].amount`);
      }
      return pair;
    });
    const lineIds = pairs.map((row) => row.lineId);
    if (new Set(lineIds).size !== lineIds.length) {
      throw new BadRequestException('finance.bank.confirmMatchesDuplicateLine');
    }
    const journalLineIds = pairs.map((row) => row.journalLineId);
    if (new Set(journalLineIds).size !== journalLineIds.length) {
      throw new BadRequestException('finance.bank.confirmMatchesDuplicateJournalLine');
    }

    return this.dataSource.transaction(async (manager) => {
      let statementDto: BankStatementDto | null = null;
      for (const pair of pairs) {
        statementDto = await this.matchLineInTx(manager, tenantId, statementId, {
          lineId: pair.lineId,
          journalLineId: pair.journalLineId,
          ...(pair.amount !== undefined ? { amount: pair.amount } : {}),
        });
      }
      if (!statementDto) {
        throw new BadRequestException('finance.bank.confirmMatchesRequired');
      }
      return statementDto;
    });
  }

  async matchLine(
    tenantId: string,
    statementId: string,
    input: MatchBankStatementLineRequest,
  ): Promise<BankStatementDto> {
    return this.dataSource.transaction(async (manager) =>
      this.matchLineInTx(manager, tenantId, statementId, input),
    );
  }

  private async matchLineInTx(
    manager: EntityManager,
    tenantId: string,
    statementId: string,
    input: MatchBankStatementLineRequest,
  ): Promise<BankStatementDto> {
    const lineId = requireTrimmed(input.lineId, 'lineId');
    const journalLineId = requireTrimmed(input.journalLineId, 'journalLineId');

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
      throw new BadRequestException('finance.bank.journalLineAccountMismatch');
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
      throw new BadRequestException('finance.bank.journalLineDebitOrCreditOnly');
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
      alreadyMatchedRows.reduce((sum, row) => sum + Math.abs(Number(row.amount)), 0),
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
      throw new BadRequestException('finance.bank.matchAmountSameSign');
    }
    if (Math.abs(matchAmount) - Math.abs(lineAmount) > 1e-9) {
      throw new BadRequestException('finance.bank.matchExceedsLineAmount');
    }
    matchAmount = round4(matchAmount);

    if (matchAmount > 0) {
      if (!(jlSigned > 0) || credit > 1e-9) {
        throw new BadRequestException('finance.bank.inflowRequiresDebitOpen');
      }
    } else if (!(jlSigned < 0) || debit > 1e-9) {
      throw new BadRequestException('finance.bank.outflowRequiresCreditOpen');
    }
    if (Math.abs(matchAmount) - openAbs > 1e-9) {
      throw new BadRequestException('finance.bank.matchExceedsJournalOpen');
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

      // Merge leftover split remainders (same date/memo/sign, still unmatched).
      const siblings = await statementLines.find({
        where: {
          tenantId,
          statementId,
          txnDate: line.txnDate,
          matchedJournalLineId: IsNull(),
        },
      });
      const lineMemo = line.memo ?? null;
      const lineSign = Math.sign(Number(line.amount));
      const mergeTargets = siblings.filter(
        (row) =>
          row.id !== line.id &&
          (row.memo ?? null) === lineMemo &&
          Math.sign(Number(row.amount)) === lineSign,
      );
      if (mergeTargets.length > 0) {
        let total = Number(line.amount);
        for (const sibling of mergeTargets) {
          total = round4(total + Number(sibling.amount));
        }
        line.amount = String(total);
        await statementLines.remove(mergeTargets);
      }

      await statementLines.save(line);
      return this.toStatementDto(statement, statementLines);
    });
  }

  /** Reopen a RECONCILED statement so matches can be adjusted again. */
  async reopenStatement(tenantId: string, statementId: string): Promise<BankStatementDto> {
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
      if (statement.status !== BankStatementStatus.RECONCILED) {
        throw new BadRequestException({
          message: 'finance.bank.cannotReopenStatementStatus',
          args: { status: statement.status },
        });
      }
      statement.status = BankStatementStatus.DRAFT;
      statement.reconciledAt = null;
      const saved = await statements.save(statement);
      return this.toStatementDto(saved, statementLines);
    });
  }

  async completeStatement(tenantId: string, statementId: string): Promise<BankStatementDto> {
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
      const bank = await manager.getRepository(BankAccountEntity).findOne({
        where: { id: statement.bankAccountId, tenantId },
      });
      if (!bank) {
        throw new BadRequestException('finance.bank.accountNotFound');
      }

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
      const sumLines = round4(lines.reduce((sum, line) => round4(sum + Number(line.amount)), 0));
      const expectedClosing = round4(opening + sumLines);
      if (Math.abs(expectedClosing - closing) > 1e-9) {
        throw new BadRequestException({
          message: 'finance.bank.openingPlusLinesMismatch',
          args: { expectedClosing, closing },
        });
      }

      const claimedByJl = new Map<string, number>();
      for (const line of lines) {
        const jlId = line.matchedJournalLineId!;
        claimedByJl.set(jlId, round4((claimedByJl.get(jlId) ?? 0) + Number(line.amount)));
      }

      let matchedNet = 0;
      for (const [jlId, claimed] of claimedByJl) {
        const jl = await journalLines.findOne({
          where: { id: jlId, tenantId },
        });
        if (!jl) {
          throw new BadRequestException({
            message: 'finance.bank.matchedJournalLineNotFound',
            args: { journalLineId: jlId },
          });
        }
        if (jl.accountId !== bank.glAccountId) {
          throw new BadRequestException({
            message: 'finance.bank.matchedJournalLineWrongAccount',
            args: { journalLineId: jlId },
          });
        }
        const journal = await manager.getRepository(GlJournalEntity).findOne({
          where: { id: jl.journalId, tenantId },
        });
        if (!journal || journal.status !== GlJournalStatus.POSTED) {
          throw new BadRequestException({
            message: 'finance.bank.matchedJournalNotPosted',
            args: { journalLineId: jlId },
          });
        }
        const jlSigned = round4(Number(jl.debit) - Number(jl.credit));
        if (Math.sign(claimed) !== Math.sign(jlSigned) && Math.abs(claimed) > 1e-9) {
          throw new BadRequestException({
            message: 'finance.bank.matchedAmountsWrongSign',
            args: { journalLineId: jlId },
          });
        }
        const globalRows = await statementLines.find({
          where: { tenantId, matchedJournalLineId: jlId },
        });
        const globalMatchedAbs = round4(
          globalRows.reduce((sum, row) => round4(sum + Math.abs(Number(row.amount))), 0),
        );
        if (globalMatchedAbs - Math.abs(jlSigned) > 1e-9) {
          throw new BadRequestException({
            message: 'finance.bank.matchedAmountsExceed',
            args: { journalLineId: jlId },
          });
        }
        matchedNet = round4(matchedNet + claimed);
      }
      if (Math.abs(matchedNet - sumLines) > 1e-9) {
        throw new BadRequestException({
          message: 'finance.bank.matchedNetMismatch',
          args: { matchedNet, sumLines },
        });
      }

      statement.status = BankStatementStatus.RECONCILED;
      statement.reconciledAt = new Date();
      const saved = await statements.save(statement);
      return this.toStatementDto(saved, statementLines, lines);
    });
  }

  private assertDraft(row: BankStatementEntity): void {
    if (row.status !== BankStatementStatus.DRAFT) {
      throw new BadRequestException({
        message: 'finance.bank.cannotModifyStatementStatus',
        args: { status: row.status },
      });
    }
  }

  private statementLineFingerprint(txnDate: string, amount: number, memo: string | null): string {
    return `${txnDate}|${round4(amount).toFixed(4)}|${String(memo ?? '').trim()}`;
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
        throw new BadRequestException({
          message: 'finance.bank.indexedAmountCannotBeZero',
          args: { label: label },
        });
      }
      const memoRaw = line.memo?.trim();
      return {
        txnDate: requireIsoDate(line.txnDate, `${label}.txnDate`),
        amount,
        memo: memoRaw ? memoRaw.slice(0, 500) : null,
      };
    });
  }

  /** Absolute matched amounts keyed by journal line id (tenant-wide). */
  private async matchedAbsByJournalLineId(tenantId: string): Promise<Map<string, number>> {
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
