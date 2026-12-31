import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type EntityManager, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  GlJournalStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  CreateGlJournalRequest,
  GlJournalDto,
  GlJournalLineDto,
  ListGlJournalsQuery,
  PageMeta,
  ReverseGlJournalRequest,
  UpdateGlJournalRequest,
} from '@silky/contracts';
import { GlAccountEntity, GlJournalEntity, GlJournalLineEntity } from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import {
  AccountingPeriodService,
  requireIsoDate,
  toIsoDateOnly,
} from '../periods/accounting-period.service.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { buildForeignCashLine } from './fx.util.js';
import {
  assertJournalBalanced,
  normalizeJournalLines as normalizeJournalLineInputs,
  normalizeMemo,
  round4,
} from './gl-math.util.js';
import { GlCoaService } from './gl-coa.service.js';
import {
  GL_BUSINESS_JOURNAL_SOURCES,
  type JournalLineInput,
  type ResolvedJournalLine,
  rethrowUtilError,
} from './gl-shared.js';

@Injectable()
export class GlJournalService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accountingPeriods: AccountingPeriodService,
    private readonly approvalWriter: ApprovalWriterService,
    private readonly coa: GlCoaService,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
  ) {}

  async hasPostedJournal(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repo = manager ? manager.getRepository(GlJournalEntity) : this.journals;
    const row = await repo.findOne({
      where: {
        tenantId,
        sourceType,
        sourceId,
        status: GlJournalStatus.POSTED,
      },
    });
    return Boolean(row);
  }

  async assertCancelAllowed(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (await this.hasPostedJournal(tenantId, sourceType, sourceId, manager)) {
      throw new BadRequestException('finance.journal.cannotCancelDocumentWithPosted');
    }
  }

  /**
   * Internal controlled reversal for a business document (invoice/AP bill).
   * Unlike the manual reverse endpoint, this is called from the document's
   * cancellation transaction after all subledger checks have passed.
   */
  /**
   * Read-only snapshot of a document-sourced POSTED journal (amount = Σ debit).
   * `reversed` when a POSTED journal_reverse already points at it.
   */
  async findDocumentJournalSnapshot(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager: EntityManager,
  ): Promise<{
    journalId: string;
    amount: number;
    reversed: boolean;
    entryDate: string;
    postedAt: Date | null;
  } | null> {
    const journals = manager.getRepository(GlJournalEntity);
    const linesRepo = manager.getRepository(GlJournalLineEntity);
    const original = await journals.findOne({
      where: {
        tenantId,
        sourceType,
        sourceId,
        status: GlJournalStatus.POSTED,
      },
    });
    if (!original) return null;
    const already = await journals.findOne({
      where: {
        tenantId,
        reversesJournalId: original.id,
        status: GlJournalStatus.POSTED,
      },
    });
    const lines = await linesRepo.find({
      where: { journalId: original.id, tenantId },
    });
    const amount = round4(lines.reduce((sum, line) => sum + Number(line.debit ?? 0), 0));
    return {
      journalId: original.id,
      amount,
      reversed: Boolean(already),
      entryDate: original.entryDate,
      postedAt: original.postedAt ?? null,
    };
  }

  async reverseJournalForDocument(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager: EntityManager,
  ): Promise<GlJournalEntity | null> {
    const journals = manager.getRepository(GlJournalEntity);
    const linesRepo = manager.getRepository(GlJournalLineEntity);
    const original = await findOneForUpdate(manager, journals, {
      tenantId,
      sourceType,
      sourceId,
      status: GlJournalStatus.POSTED,
    });
    if (!original) return null;

    const already = await journals.findOne({
      where: {
        tenantId,
        reversesJournalId: original.id,
        status: GlJournalStatus.POSTED,
      },
    });
    if (already) return already;

    const lines = await linesRepo.find({
      where: { journalId: original.id, tenantId },
      order: { createdAt: 'ASC' },
    });
    if (lines.length === 0) {
      throw new BadRequestException('finance.journal.noLinesToReverse');
    }

    const entryDate = toIsoDateOnly(new Date());
    await this.accountingPeriods.assertOpenForDate(tenantId, entryDate, manager);
    const reversing = await journals.save(
      journals.create({
        tenantId,
        number: nextDocumentNumber('GJ'),
        status: GlJournalStatus.POSTED,
        sourceType: 'journal_reverse',
        sourceId: original.id,
        memo: `Reversal of ${original.number}`,
        entryDate,
        reversesJournalId: original.id,
        postedAt: new Date(),
      }),
    );
    await linesRepo.save(
      lines.map((line) =>
        linesRepo.create({
          tenantId,
          journalId: reversing.id,
          accountId: line.accountId,
          debit: line.credit,
          credit: line.debit,
          foreignDebit: line.foreignCredit ?? null,
          foreignCredit: line.foreignDebit ?? null,
          exchangeRate: line.exchangeRate ?? null,
          memo: line.memo,
        }),
      ),
    );
    return reversing;
  }

  /**
   * Idempotent: skips when a POSTED journal already exists for sourceType+sourceId.
   */
  async postBalancedJournal(
    tenantId: string,
    input: {
      sourceType: string;
      sourceId: string;
      memo: string;
      lines: JournalLineInput[];
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<GlJournalEntity | null> {
    const journals = manager.getRepository(GlJournalEntity);
    const linesRepo = manager.getRepository(GlJournalLineEntity);

    const existing = await journals.findOne({
      where: {
        tenantId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        status: GlJournalStatus.POSTED,
      },
    });
    if (existing) {
      return null;
    }

    const entryDate = input.entryDate
      ? requireIsoDate(input.entryDate, 'entryDate')
      : toIsoDateOnly(new Date());
    await this.accountingPeriods.assertOpenForDate(tenantId, entryDate, manager);

    const normalized = this.normalizeLines(input.lines);
    this.assertBalanced(normalized);

    let journal: GlJournalEntity;
    try {
      journal = await journals.save(
        journals.create({
          tenantId,
          number: nextDocumentNumber('GJ'),
          status: GlJournalStatus.POSTED,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          memo: input.memo,
          entryDate,
          reversesJournalId: null,
          postedAt: new Date(),
        }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        const raced = await journals.findOne({
          where: {
            tenantId,
            sourceType: input.sourceType,
            sourceId: input.sourceId,
            status: GlJournalStatus.POSTED,
          },
        });
        if (raced) {
          return null;
        }
      }
      throw err;
    }

    await linesRepo.save(
      normalized.map((line) =>
        linesRepo.create({
          tenantId,
          journalId: journal.id,
          accountId: line.accountId,
          debit: String(line.debit),
          credit: String(line.credit),
          memo: line.memo,
        }),
      ),
    );

    return journal;
  }

  async listJournals(
    tenantId: string,
    query: ListGlJournalsQuery = {},
  ): Promise<{ items: GlJournalDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.journals.createQueryBuilder('j').where('j.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (!Object.values(GlJournalStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'finance.journal.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('j.status = :status', { status: query.status });
    }
    if (query.sourceType) {
      qb.andWhere('j.sourceType = :sourceType', {
        sourceType: query.sourceType,
      });
    }
    if (query.sourceId) {
      qb.andWhere('j.sourceId = :sourceId', { sourceId: query.sourceId });
    }
    if (query.from) {
      const from = requireIsoDate(query.from, 'from');
      qb.andWhere('j.entryDate >= :from', { from });
    }
    if (query.to) {
      const to = requireIsoDate(query.to, 'to');
      qb.andWhere('j.entryDate <= :to', { to });
    }
    qb.orderBy('j.entryDate', 'DESC').addOrderBy('j.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    const journalIds = rows.map((row) => row.id);
    const allLines =
      journalIds.length === 0
        ? []
        : await this.journalLines.find({
            where: { tenantId, journalId: In(journalIds) },
            order: { createdAt: 'ASC' },
          });
    const linesByJournalId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByJournalId.get(line.journalId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByJournalId.set(line.journalId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toJournalDto(row, linesByJournalId.get(row.id) ?? [])),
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

  async getJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    const row = await this.journals.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.journal.notFound');
    }
    return this.toJournalDto(row);
  }

  async createJournal(tenantId: string, input: CreateGlJournalRequest): Promise<GlJournalDto> {
    await this.coa.ensureDefaultAccounts(tenantId);
    const entryDate = requireIsoDate(input.entryDate, 'entryDate');
    const resolved = await this.resolveManualJournalLines(tenantId, input.lines ?? []);
    this.assertBalanced(resolved);
    await this.assertPostableAccounts(tenantId, resolved);

    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const journal = await journals.save(
        journals.create({
          tenantId,
          number: nextDocumentNumber('GJ'),
          status: GlJournalStatus.DRAFT,
          sourceType: null,
          sourceId: null,
          memo: this.normalizeMemo(input.memo),
          entryDate,
          reversesJournalId: null,
          postedAt: null,
        }),
      );
      await linesRepo.save(
        resolved.map((line) =>
          linesRepo.create({
            tenantId,
            journalId: journal.id,
            accountId: line.accountId,
            debit: String(line.debit),
            credit: String(line.credit),
            foreignDebit: line.foreignDebit == null ? null : String(line.foreignDebit),
            foreignCredit: line.foreignCredit == null ? null : String(line.foreignCredit),
            exchangeRate: line.exchangeRate == null ? null : String(line.exchangeRate),
            memo: line.memo,
          }),
        ),
      );
      return this.toJournalDto(
        journal,
        await linesRepo.find({
          where: { journalId: journal.id, tenantId },
          order: { createdAt: 'ASC' },
        }),
      );
    });
  }

  async updateJournal(
    tenantId: string,
    id: string,
    input: UpdateGlJournalRequest,
  ): Promise<GlJournalDto> {
    if (input.memo === undefined && input.lines === undefined && input.entryDate === undefined) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const row = await findOneForUpdate(manager, journals, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.journal.notFound');
      }
      if (row.status !== GlJournalStatus.DRAFT) {
        throw new BadRequestException('finance.journal.onlyDraftCanUpdate');
      }
      if (input.entryDate !== undefined) {
        row.entryDate = requireIsoDate(input.entryDate, 'entryDate');
      }
      if (input.memo !== undefined) {
        row.memo = this.normalizeMemo(input.memo);
      }
      if (input.lines !== undefined) {
        const resolved = await this.resolveManualJournalLines(tenantId, input.lines, manager);
        this.assertBalanced(resolved);
        await this.assertPostableAccounts(tenantId, resolved, manager);
        await linesRepo.delete({ journalId: row.id, tenantId });
        await linesRepo.save(
          resolved.map((line) =>
            linesRepo.create({
              tenantId,
              journalId: row.id,
              accountId: line.accountId,
              debit: String(line.debit),
              credit: String(line.credit),
              foreignDebit: line.foreignDebit == null ? null : String(line.foreignDebit),
              foreignCredit: line.foreignCredit == null ? null : String(line.foreignCredit),
              exchangeRate: line.exchangeRate == null ? null : String(line.exchangeRate),
              memo: line.memo,
            }),
          ),
        );
      }
      const saved = await journals.save(row);
      return this.toJournalDto(saved);
    });
  }

  async deleteJournal(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const row = await findOneForUpdate(manager, journals, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.journal.notFound');
      }
      if (row.status !== GlJournalStatus.DRAFT) {
        throw new BadRequestException('finance.journal.onlyDraftCanDelete');
      }
      await linesRepo.delete({ journalId: row.id, tenantId });
      await journals.remove(row);
    });
  }

  /**
   * Manual journals must go through ApprovalRequest; posting happens on final approve.
   * Kept for API clarity (same pattern as SO confirm → mustSubmit).
   */
  async postJournal(_tenantId: string, _id: string): Promise<GlJournalDto> {
    throw new BadRequestException('finance.journal.mustSubmitForApproval');
  }

  async submitJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const row = await findOneForUpdate(manager, journals, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.journal.notFound');
      }
      if (row.status !== GlJournalStatus.DRAFT) {
        throw new BadRequestException({
          message: 'finance.journal.cannotSubmitStatus',
          args: { status: row.status },
        });
      }
      if (row.sourceType) {
        throw new BadRequestException('finance.journal.onlyManualCanSubmit');
      }
      const lines = await linesRepo.find({
        where: { journalId: row.id, tenantId },
      });
      const normalized = lines.map((line) => ({
        accountId: line.accountId,
        debit: Number(line.debit),
        credit: Number(line.credit),
        memo: line.memo,
      }));
      this.assertBalanced(normalized);
      await this.assertPostableAccounts(tenantId, normalized, manager);
      await this.accountingPeriods.assertOpenForDate(tenantId, row.entryDate, manager);
      const documentAmount = round4(normalized.reduce((sum, line) => round4(sum + line.debit), 0));
      row.status = GlJournalStatus.PENDING_APPROVAL;
      await journals.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.GL_JOURNAL,
          documentId: row.id,
          documentAmount,
        },
        manager,
      );
      return this.toJournalDto(row, lines);
    });
  }

  async applyApprovedGlJournal(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const journals = manager.getRepository(GlJournalEntity);
    const linesRepo = manager.getRepository(GlJournalLineEntity);
    const row = await findOneForUpdate(manager, journals, { id, tenantId });
    if (!row) {
      throw new NotFoundException('finance.journal.notFound');
    }
    if (row.status !== GlJournalStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'finance.journal.cannotPostStatus',
        args: { status: row.status },
      });
    }
    const lines = await linesRepo.find({
      where: { journalId: row.id, tenantId },
    });
    const normalized = lines.map((line) => ({
      accountId: line.accountId,
      debit: Number(line.debit),
      credit: Number(line.credit),
      memo: line.memo,
    }));
    this.assertBalanced(normalized);
    await this.assertPostableAccounts(tenantId, normalized, manager);
    await this.accountingPeriods.assertOpenForDate(tenantId, row.entryDate, manager);
    row.status = GlJournalStatus.POSTED;
    row.postedAt = new Date();
    await journals.save(row);
  }

  async revertGlJournalApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const journals = manager.getRepository(GlJournalEntity);
    const row = await findOneForUpdate(manager, journals, { id, tenantId });
    if (!row) {
      throw new NotFoundException('finance.journal.notFound');
    }
    if (row.status !== GlJournalStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'finance.journal.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = GlJournalStatus.DRAFT;
    await journals.save(row);
  }

  async reverseJournal(
    tenantId: string,
    id: string,
    input: ReverseGlJournalRequest = {},
  ): Promise<GlJournalDto> {
    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const row = await findOneForUpdate(manager, journals, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.journal.notFound');
      }
      if (row.status !== GlJournalStatus.POSTED) {
        throw new BadRequestException('finance.journal.onlyPostedCanReverse');
      }
      if (row.reversesJournalId) {
        throw new BadRequestException('finance.journal.cannotReverseReversing');
      }
      if (row.sourceType != null && GL_BUSINESS_JOURNAL_SOURCES.has(row.sourceType)) {
        throw new BadRequestException('finance.journal.cannotReverseBusinessJournal');
      }
      const already = await journals.findOne({
        where: { tenantId, reversesJournalId: row.id },
      });
      if (already) {
        throw new BadRequestException('finance.journal.alreadyReversed');
      }

      const entryDate = input.entryDate
        ? requireIsoDate(input.entryDate, 'entryDate')
        : row.entryDate;
      await this.accountingPeriods.assertOpenForDate(tenantId, entryDate, manager);

      const lines = await linesRepo.find({
        where: { journalId: row.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      if (lines.length === 0) {
        throw new BadRequestException('finance.journal.noLinesToReverse');
      }

      const reversing = await journals.save(
        journals.create({
          tenantId,
          number: nextDocumentNumber('GJ'),
          status: GlJournalStatus.POSTED,
          sourceType: 'journal_reverse',
          sourceId: row.id,
          memo: `Reversal of ${row.number}`,
          entryDate,
          reversesJournalId: row.id,
          postedAt: new Date(),
        }),
      );
      const reversingLines = await linesRepo.save(
        lines.map((line) =>
          linesRepo.create({
            tenantId,
            journalId: reversing.id,
            accountId: line.accountId,
            debit: line.credit,
            credit: line.debit,
            foreignDebit: line.foreignCredit ?? null,
            foreignCredit: line.foreignDebit ?? null,
            exchangeRate: line.exchangeRate ?? null,
            memo: line.memo,
          }),
        ),
      );
      return this.toJournalDto(reversing, reversingLines);
    });
  }

  normalizeLines(lines: JournalLineInput[]): Array<{
    accountId: string;
    debit: number;
    credit: number;
    memo: string | null;
  }> {
    try {
      return normalizeJournalLineInputs(lines);
    } catch (err) {
      rethrowUtilError(err);
    }
  }

  assertBalanced(lines: Array<{ debit: number; credit: number }>): void {
    try {
      assertJournalBalanced(lines);
    } catch (err) {
      rethrowUtilError(err);
    }
  }

  async assertPostableAccounts(
    tenantId: string,
    lines: Array<{ accountId: string }>,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(GlAccountEntity) : this.accounts;
    for (const line of lines) {
      const account = await repo.findOne({
        where: { id: line.accountId, tenantId },
      });
      if (!account) {
        throw new BadRequestException({
          message: 'finance.coa.notFoundById',
          args: { accountId: line.accountId },
        });
      }
      if (!account.isPostable) {
        throw new BadRequestException({
          message: 'finance.coa.notPostable',
          args: { code: account.code },
        });
      }
    }
  }

  normalizeMemo(value: string | null | undefined): string | null {
    try {
      return normalizeMemo(value);
    } catch (err) {
      rethrowUtilError(err);
    }
  }

  async resolveManualJournalLines(
    tenantId: string,
    lines: CreateGlJournalRequest['lines'],
    manager?: EntityManager,
  ): Promise<ResolvedJournalLine[]> {
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new BadRequestException('finance.journal.requiresAtLeastTwoLines');
    }
    const base = await this.coa.requireBaseCurrency(tenantId);
    const accountsRepo = manager ? manager.getRepository(GlAccountEntity) : this.accounts;
    const resolved: ResolvedJournalLine[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      const accountId = String(line.accountId || '').trim();
      if (!accountId) {
        throw new BadRequestException({
          message: 'finance.journal.lineAccountIdRequired',
          args: { line: i + 1 },
        });
      }
      const account = await accountsRepo.findOne({
        where: { id: accountId, tenantId },
      });
      if (!account) {
        throw new BadRequestException({
          message: 'finance.coa.notFoundById',
          args: { accountId },
        });
      }
      const accountCurrency = account.currency ?? null;
      const isForeign = accountCurrency != null && accountCurrency !== base;
      const hasForeignInput =
        line.foreignDebit != null || line.foreignCredit != null || line.exchangeRate != null;

      if (isForeign) {
        if (line.exchangeRate == null) {
          throw new BadRequestException({
            message: 'finance.fx.rateRequiredForForeignCash',
            args: { line: i + 1 },
          });
        }
        let built: ReturnType<typeof buildForeignCashLine>;
        try {
          built = buildForeignCashLine({
            foreignDebit: line.foreignDebit,
            foreignCredit: line.foreignCredit,
            exchangeRate: line.exchangeRate,
          });
        } catch (err) {
          rethrowUtilError(err);
        }
        resolved.push({
          accountId,
          debit: built.debit,
          credit: built.credit,
          foreignDebit: built.foreignDebit,
          foreignCredit: built.foreignCredit,
          exchangeRate: built.exchangeRate,
          memo: this.normalizeMemo(line.memo),
        });
        continue;
      }

      if (hasForeignInput) {
        throw new BadRequestException({
          message: 'finance.fx.foreignNotAllowedOnBaseAccount',
          args: { line: i + 1 },
        });
      }
      const debit = round4(Number(line.debit) || 0);
      const credit = round4(Number(line.credit) || 0);
      if (debit < 0 || credit < 0) {
        throw new BadRequestException({
          message: 'finance.journal.lineAmountsNonNegative',
          args: { line: i + 1 },
        });
      }
      if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
        throw new BadRequestException({
          message: 'finance.journal.lineExactlyOneAmount',
          args: { line: i + 1 },
        });
      }
      resolved.push({
        accountId,
        debit,
        credit,
        foreignDebit: null,
        foreignCredit: null,
        exchangeRate: null,
        memo: this.normalizeMemo(line.memo),
      });
    }
    return resolved;
  }

  async toJournalDto(row: GlJournalEntity, lines?: GlJournalLineEntity[]): Promise<GlJournalDto> {
    const resolved =
      lines ??
      (await this.journalLines.find({
        where: { journalId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      status: row.status,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      memo: row.memo,
      entryDate: row.entryDate,
      reversesJournalId: row.reversesJournalId,
      postedAt: row.postedAt?.toISOString() ?? null,
      lines: resolved.map((line) => this.toJournalLineDto(line)),
    };
  }

  private toJournalLineDto(row: GlJournalLineEntity): GlJournalLineDto {
    return {
      id: row.id,
      accountId: row.accountId,
      debit: Number(row.debit),
      credit: Number(row.credit),
      foreignDebit: row.foreignDebit == null ? null : Number(row.foreignDebit),
      foreignCredit: row.foreignCredit == null ? null : Number(row.foreignCredit),
      exchangeRate: row.exchangeRate == null ? null : Number(row.exchangeRate),
      memo: row.memo,
    };
  }
}
