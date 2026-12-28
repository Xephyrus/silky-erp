import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  GlAccountType,
  GlJournalStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  CashFlowAccountMappingDto,
  CashFlowMethod,
  CashFlowSection,
  CashFlowStatementDto,
  CashFlowWcRole,
  CreateCashFlowAccountMappingRequest,
  GlAccountBalanceDto,
  GlAccountBalancesQuery,
  ListCashFlowAccountMappingsQuery,
  Paginated,
  UpdateCashFlowAccountMappingRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  CashFlowAccountMappingEntity,
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import {
  requireIsoDate,
  toIsoDateOnly,
} from '../periods/accounting-period.service.js';
import {
  applyCashSignedAmount,
  buildIndirectOperatingAdjustments,
  classifyCashFlowSection,
  computePeriodNetIncome,
  defaultCashFlowMappingSeeds,
  emptySectionTotals,
  pickCounterpartLine,
  signedNetToInOut,
} from './cash-flow.util.js';
import { round4 } from './gl-math.util.js';
import { GlCoaService } from './gl-coa.service.js';

@Injectable()
export class GlCashFlowService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly coa: GlCoaService,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
    @InjectRepository(CashFlowAccountMappingEntity)
    private readonly cashFlowMappings: Repository<CashFlowAccountMappingEntity>,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
    @InjectRepository(BankAccountEntity)
    private readonly bankAccounts: Repository<BankAccountEntity>,
  ) {}

  /** Seed default cash-flow mappings from former hardcoded code sets (idempotent). */
  async ensureDefaultCashFlowMappings(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.coa.ensureDefaultAccounts(tenantId, manager);
    const mappingRepo = manager
      ? manager.getRepository(CashFlowAccountMappingEntity)
      : this.cashFlowMappings;
    const accountsRepo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    const existing = await mappingRepo.find({ where: { tenantId } });
    const byAccountId = new Set(existing.map((row) => row.accountId));
    const seeds = defaultCashFlowMappingSeeds();
    const codes = seeds.map((s) => s.code);
    const accounts =
      codes.length === 0
        ? []
        : await accountsRepo.find({
            where: { tenantId, code: In(codes) },
          });
    const accountByCode = new Map(accounts.map((a) => [a.code, a]));
    const toCreate: CashFlowAccountMappingEntity[] = [];
    for (const seed of seeds) {
      const account = accountByCode.get(seed.code);
      if (!account || byAccountId.has(account.id)) continue;
      toCreate.push(
        mappingRepo.create({
          tenantId,
          accountId: account.id,
          section: seed.section,
          wcRole: seed.wcRole,
          isSystem: true,
        }),
      );
      byAccountId.add(account.id);
    }
    if (toCreate.length > 0) {
      await mappingRepo.save(toCreate);
    }
  }

  async listCashFlowAccountMappings(
    tenantId: string,
    query: ListCashFlowAccountMappingsQuery = {},
  ): Promise<Paginated<CashFlowAccountMappingDto>> {
    await this.ensureDefaultCashFlowMappings(tenantId);
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.cashFlowMappings.findAndCount({
      where: { tenantId },
      order: { createdAt: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const items = await this.toCashFlowMappingDtos(tenantId, rows);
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

  async createCashFlowAccountMapping(
    tenantId: string,
    input: CreateCashFlowAccountMappingRequest,
  ): Promise<CashFlowAccountMappingDto> {
    const section = this.requireCashFlowSection(input.section);
    const wcRole = this.requireCashFlowWcRole(input.wcRole ?? 'none');
    const saved = await this.dataSource.transaction(async (manager) => {
      await this.ensureDefaultCashFlowMappings(tenantId, manager);
      const account = await this.coa.requireAccountById(
        tenantId,
        String(input.accountId || '').trim(),
        manager,
      );
      if (account.code === '1001') {
        throw new BadRequestException('finance.cashFlow.mapping.cashAccount');
      }
      const repo = manager.getRepository(CashFlowAccountMappingEntity);
      const dup = await repo.findOne({
        where: { tenantId, accountId: account.id },
      });
      if (dup) {
        throw new BadRequestException({
          message: 'finance.cashFlow.mapping.exists',
          args: { code: account.code },
        });
      }
      return repo.save(
        repo.create({
          tenantId,
          accountId: account.id,
          section,
          wcRole,
          isSystem: false,
        }),
      );
    });
    const [dto] = await this.toCashFlowMappingDtos(tenantId, [saved]);
    return dto;
  }

  async updateCashFlowAccountMapping(
    tenantId: string,
    id: string,
    input: UpdateCashFlowAccountMappingRequest,
  ): Promise<CashFlowAccountMappingDto> {
    if (input.section === undefined && input.wcRole === undefined) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CashFlowAccountMappingEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.cashFlow.mapping.notFound');
      }
      if (input.section !== undefined) {
        row.section = this.requireCashFlowSection(input.section);
      }
      if (input.wcRole !== undefined) {
        row.wcRole = this.requireCashFlowWcRole(input.wcRole);
      }
      return repo.save(row);
    });
    const [dto] = await this.toCashFlowMappingDtos(tenantId, [saved]);
    return dto;
  }

  async deleteCashFlowAccountMapping(
    tenantId: string,
    id: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CashFlowAccountMappingEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.cashFlow.mapping.notFound');
      }
      if (row.isSystem) {
        throw new BadRequestException('finance.cashFlow.mapping.systemDelete');
      }
      // Hard delete so unique (tenantId, accountId) allows re-create.
      await repo.remove(row);
    });
  }

  private async loadCashFlowClassificationMaps(
    tenantId: string,
  ): Promise<{
    sectionByCode: Map<string, CashFlowSection>;
    wcCodes: Set<string>;
  }> {
    await this.ensureDefaultCashFlowMappings(tenantId);
    const rows = await this.cashFlowMappings.find({ where: { tenantId } });
    const accountIds = [...new Set(rows.map((r) => r.accountId))];
    const accounts =
      accountIds.length === 0
        ? []
        : await this.accounts.find({
            where: { tenantId, id: In(accountIds) },
          });
    const codeById = new Map(accounts.map((a) => [a.id, a.code]));
    const sectionByCode = new Map<string, CashFlowSection>();
    const wcCodes = new Set<string>();
    for (const row of rows) {
      const code = codeById.get(row.accountId);
      if (!code) continue;
      sectionByCode.set(code, row.section);
      if (row.wcRole === 'asset' || row.wcRole === 'liability') {
        wcCodes.add(code);
      }
    }
    return { sectionByCode, wcCodes };
  }

  private async toCashFlowMappingDtos(
    tenantId: string,
    rows: CashFlowAccountMappingEntity[],
  ): Promise<CashFlowAccountMappingDto[]> {
    if (rows.length === 0) return [];
    const accountIds = [...new Set(rows.map((r) => r.accountId))];
    const accounts = await this.accounts.find({
      where: { tenantId, id: In(accountIds) },
    });
    const byId = new Map(accounts.map((a) => [a.id, a]));
    return rows
      .map((row) => {
        const account = byId.get(row.accountId);
        return {
          id: row.id,
          tenantId: row.tenantId,
          accountId: row.accountId,
          accountCode: account?.code ?? '',
          accountName: account?.name ?? '',
          section: row.section,
          wcRole: row.wcRole,
          isSystem: row.isSystem,
        };
      })
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  }

  private requireCashFlowSection(value: string): CashFlowSection {
    if (
      value !== 'operating' &&
      value !== 'investing' &&
      value !== 'financing'
    ) {
      throw new BadRequestException('finance.cashFlow.mapping.invalidSection');
    }
    return value;
  }

  private requireCashFlowWcRole(value: string): CashFlowWcRole {
    if (value !== 'none' && value !== 'asset' && value !== 'liability') {
      throw new BadRequestException('finance.cashFlow.mapping.invalidWcRole');
    }
    return value;
  }

  async getCashFlowStatement(
    tenantId: string,
    query: { from: string; to: string; method?: CashFlowMethod | string },
  ): Promise<CashFlowStatementDto> {
    const from = requireIsoDate(query.from, 'from');
    const to = requireIsoDate(query.to, 'to');
    if (from > to) {
      throw new BadRequestException('finance.cashFlow.fromOnOrBeforeTo');
    }
    const methodRaw = (query.method ?? 'direct').trim().toLowerCase();
    if (methodRaw !== 'direct' && methodRaw !== 'indirect') {
      throw new BadRequestException('finance.cashFlow.invalidMethod');
    }
    const method: CashFlowMethod = methodRaw;

    await this.coa.ensureDefaultAccounts(tenantId);
    const { sectionByCode, wcCodes } =
      await this.loadCashFlowClassificationMaps(tenantId);
    const accounts = await this.accounts.find({ where: { tenantId } });
    const accountById = new Map(accounts.map((row) => [row.id, row]));
    const bankRows = await this.bankAccounts.find({
      where: { tenantId },
      select: ['glAccountId'],
    });
    const bankGlAccountIds = new Set(
      bankRows.map((row) => row.glAccountId).filter(Boolean),
    );
    const cashAccounts = accounts.filter(
      (account) =>
        account.code === '1001' ||
        Boolean(account.currency) ||
        bankGlAccountIds.has(account.id),
    );
    const cashIds = cashAccounts.map((account) => account.id);
    if (cashIds.length === 0) {
      const cash = await this.coa.requireAccountByCode(tenantId, '1001');
      cashIds.push(cash.id);
    }

    const dayBeforeFrom = (() => {
      const d = new Date(`${from}T00:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return toIsoDateOnly(d);
    })();
    const { items: openingBalances } = await this.getAccountBalances(tenantId, {
      asOf: dayBeforeFrom,
    });
    const { items: closingBalances } = await this.getAccountBalances(tenantId, {
      asOf: to,
    });
    const openingById = new Map(
      openingBalances.map((row) => [row.accountId, row]),
    );
    const closingById = new Map(
      closingBalances.map((row) => [row.accountId, row]),
    );
    const openingCash = round4(
      cashIds.reduce(
        (sum, accountId) => sum + (openingById.get(accountId)?.balance ?? 0),
        0,
      ),
    );
    const closingCash = round4(
      cashIds.reduce(
        (sum, accountId) => sum + (closingById.get(accountId)?.balance ?? 0),
        0,
      ),
    );

    const cashLines = await this.journalLines
      .createQueryBuilder('line')
      .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.accountId IN (:...cashIds)', { cashIds })
      .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
      .andWhere('j.entryDate >= :from', { from })
      .andWhere('j.entryDate <= :to', { to })
      .getMany();

    const journalIds = [...new Set(cashLines.map((line) => line.journalId))];
    const allLines =
      journalIds.length === 0
        ? []
        : await this.journalLines
            .createQueryBuilder('line')
            .where('line.tenantId = :tenantId', { tenantId })
            .andWhere('line.journalId IN (:...journalIds)', { journalIds })
            .getMany();
    const linesByJournal = new Map<string, GlJournalLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesByJournal.get(line.journalId) ?? [];
      bucket.push(line);
      linesByJournal.set(line.journalId, bucket);
    }

    const totals = emptySectionTotals();
    for (const cashLine of cashLines) {
      const journalLines = (linesByJournal.get(cashLine.journalId) ?? []).map(
        (line) => ({
          accountId: line.accountId,
          debit: Number(line.debit),
          credit: Number(line.credit),
        }),
      );
      const counterpart = pickCounterpartLine(cashIds, journalLines);
      // Pure cash-to-cash transfer: no non-cash counterpart, so it must not be
      // classified into investing/financing. Net cash is unchanged.
      if (!counterpart) {
        continue;
      }
      const counterpartAccount = counterpart
        ? accountById.get(counterpart.accountId)
        : null;
      const section = classifyCashFlowSection(
        counterpartAccount?.code,
        counterpartAccount?.type ?? null,
        sectionByCode,
      );
      // Indirect: skip operating cash lines (covered by net income + WC).
      if (method === 'indirect' && section === 'operating') {
        continue;
      }
      applyCashSignedAmount(
        totals,
        section,
        round4(Number(cashLine.debit) - Number(cashLine.credit)),
      );
    }

    let operatingAdjustments: CashFlowStatementDto['operatingAdjustments'];
    if (method === 'indirect') {
      const plLines = await this.journalLines
        .createQueryBuilder('line')
        .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
        .innerJoin(GlAccountEntity, 'a', 'a.id = line.accountId')
        .select('a.type', 'accountType')
        .addSelect('line.debit', 'debit')
        .addSelect('line.credit', 'credit')
        .addSelect('j.sourceType', 'sourceType')
        .where('line.tenantId = :tenantId', { tenantId })
        .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
        .andWhere('j.entryDate >= :from', { from })
        .andWhere('j.entryDate <= :to', { to })
        .andWhere('a.type IN (:...types)', {
          types: [GlAccountType.REVENUE, GlAccountType.EXPENSE],
        })
        .getRawMany<{
          accountType: GlAccountType;
          debit: string;
          credit: string;
          sourceType: string | null;
        }>();

      const netIncome = computePeriodNetIncome(
        plLines.map((row) => ({
          accountType: row.accountType,
          debit: Number(row.debit) || 0,
          credit: Number(row.credit) || 0,
          sourceType: row.sourceType,
        })),
      );
      const { adjustments, operatingNet } = buildIndirectOperatingAdjustments({
        netIncome,
        balances: accounts.map((account) => ({
          code: account.code,
          openingBalance: openingById.get(account.id)?.balance ?? 0,
          closingBalance: closingById.get(account.id)?.balance ?? 0,
        })),
        wcCodes,
      });
      operatingAdjustments = adjustments;
      const op = signedNetToInOut(operatingNet);
      totals.operating.inflow = op.inflow;
      totals.operating.outflow = op.outflow;
    }

    const sections = (
      ['operating', 'investing', 'financing'] as const
    ).map((section) => {
      const row = totals[section];
      return {
        section,
        inflow: row.inflow,
        outflow: row.outflow,
        net: round4(row.inflow - row.outflow),
      };
    });
    const netChange = round4(
      sections.reduce((sum, row) => round4(sum + row.net), 0),
    );

    return {
      from,
      to,
      method,
      openingCash: round4(openingCash),
      closingCash: round4(closingCash),
      sections,
      ...(operatingAdjustments ? { operatingAdjustments } : {}),
      netChange,
    };
  }

  async getAccountBalances(
    tenantId: string,
    query: GlAccountBalancesQuery = {},
    manager?: EntityManager,
  ): Promise<Paginated<GlAccountBalanceDto>> {
    await this.coa.ensureDefaultAccounts(tenantId, manager);
    const accountsRepo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    const linesRepo = manager
      ? manager.getRepository(GlJournalLineEntity)
      : this.journalLines;
    const asOfDate = query.asOf
      ? (() => {
          const raw = query.asOf!.trim();
          if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
            return raw;
          }
          const parsed = new Date(raw);
          if (Number.isNaN(parsed.getTime())) {
            throw new BadRequestException('finance.balances.invalidAsOf');
          }
          return toIsoDateOnly(parsed);
        })()
      : toIsoDateOnly(new Date());

    const paginate = query.page != null || query.pageSize != null;
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const [accounts, total] = paginate
      ? await accountsRepo.findAndCount({
          where: { tenantId },
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : [
          await accountsRepo.find({
            where: { tenantId },
            order: { code: 'ASC' },
          }),
          0,
        ];
    const resolvedTotal = paginate ? total : accounts.length;

    const sumsQb = linesRepo
      .createQueryBuilder('line')
      .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
      .select('line.accountId', 'accountId')
      .addSelect('COALESCE(SUM(line.debit), 0)', 'debitTotal')
      .addSelect('COALESCE(SUM(line.credit), 0)', 'creditTotal')
      .addSelect('COALESCE(SUM(line.foreignDebit), 0)', 'foreignDebitTotal')
      .addSelect('COALESCE(SUM(line.foreignCredit), 0)', 'foreignCreditTotal')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
      .andWhere('j.entryDate <= :asOfDate', { asOfDate })
      .groupBy('line.accountId');
    if (paginate && accounts.length > 0) {
      sumsQb.andWhere('line.accountId IN (:...accountIds)', {
        accountIds: accounts.map((row) => row.id),
      });
    }
    const rows: Array<{
      accountId: string;
      debitTotal: string;
      creditTotal: string;
      foreignDebitTotal: string;
      foreignCreditTotal: string;
    }> =
      accounts.length === 0
        ? []
        : await sumsQb.getRawMany();

    const byAccount = new Map(
      rows.map((row) => [
        row.accountId,
        {
          debitTotal: Number(row.debitTotal) || 0,
          creditTotal: Number(row.creditTotal) || 0,
          foreignDebitTotal: Number(row.foreignDebitTotal) || 0,
          foreignCreditTotal: Number(row.foreignCreditTotal) || 0,
        },
      ]),
    );

    const items = accounts.map((account) => {
      const totals = byAccount.get(account.id) ?? {
        debitTotal: 0,
        creditTotal: 0,
        foreignDebitTotal: 0,
        foreignCreditTotal: 0,
      };
      const currency = account.currency ?? null;
      return {
        accountId: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        debitTotal: round4(totals.debitTotal),
        creditTotal: round4(totals.creditTotal),
        balance: round4(totals.debitTotal - totals.creditTotal),
        currency,
        foreignBalance: currency
          ? round4(totals.foreignDebitTotal - totals.foreignCreditTotal)
          : null,
      };
    });
    return {
      items,
      meta: {
        page: paginate ? page : 1,
        pageSize: paginate ? pageSize : Math.max(1, resolvedTotal),
        total: resolvedTotal,
        totalPages: paginate
          ? Math.max(1, Math.ceil(resolvedTotal / pageSize))
          : 1,
      },
    };
  }
}
