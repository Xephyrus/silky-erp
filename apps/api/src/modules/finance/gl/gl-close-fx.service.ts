import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, LessThanOrEqual, type EntityManager } from 'typeorm';
import {
  GlAccountType,
  GlJournalStatus,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
} from '@silky/common';
import type {
  FxExposureDto,
  FxRevaluationRequest,
  GlJournalDto,
  MonthEndPlCloseRequest,
  YearEndPlCloseRequest,
} from '@silky/contracts';
import {
  GlJournalEntity,
  GlJournalLineEntity,
  PurchaseDebitNoteEntity,
  PurchaseInvoiceEntity,
  SalesCreditNoteEntity,
  SalesInvoiceEntity,
} from '@silky/database';
import {
  AccountingPeriodService,
  requireIsoDate,
  toIsoDateOnly,
} from '../periods/accounting-period.service.js';
import { buildYearEndToRetainedLines } from './pl-close.util.js';
import {
  assertValidCurrency,
  cashFxRevaluationDelta,
  toBase,
} from './fx.util.js';
import {
  type FxOpenDoc,
  fxRevaluationDelta,
  monthEndIsoDate,
  parseClosingRates,
  sumForeignExposureBase,
} from './fx-reval.util.js';
import { round4 } from './gl-math.util.js';
import { GlCashFlowService } from './gl-cash-flow.service.js';
import { GlCoaService } from './gl-coa.service.js';
import { GlJournalService } from './gl-journal.service.js';
import {
  type JournalLineInput,
  rethrowUtilError,
} from './gl-shared.js';

@Injectable()
export class GlCloseFxService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accountingPeriods: AccountingPeriodService,
    private readonly coa: GlCoaService,
    private readonly journals: GlJournalService,
    private readonly cashFlow: GlCashFlowService,
  ) {}

  /**
   * Year-end: (1) zero REVENUE/EXPENSE into 3103 as of Dec 31 (skippable if
   * already month-closed); (2) transfer 3103 → 3104. Idempotent.
   */
  async postYearEndPlClose(
    tenantId: string,
    input: YearEndPlCloseRequest,
  ): Promise<GlJournalDto> {
    const year = Number(input.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('finance.yearEnd.yearRange');
    }
    const entryDate = `${year}-12-31`;
    const sourceId = String(year);

    return this.dataSource.transaction(async (manager) => {
      await this.accountingPeriods.lockPeriodForDate(
        tenantId,
        entryDate,
        manager,
      );

      const plClose = await this.postPlCloseToCurrentYearProfit(
        tenantId,
        {
          sourceType: 'year_end_pl_close',
          sourceId,
          entryDate,
          memo: `Year-end P&L close ${year}`,
          allowEmptySkip: true,
        },
        manager,
      );

      const transfer = await this.postYearEndToRetained(
        tenantId,
        { year: sourceId, entryDate },
        manager,
      );

      if (transfer) return transfer;
      if (plClose) return plClose;
      throw new BadRequestException('finance.yearEnd.nothingToClose');
    });
  }

  /**
   * Month-end P/L close: zero REVENUE/EXPENSE into 3103 as of month end.
   * Idempotent on sourceType=month_end_pl_close + sourceId=YYYY-MM.
   * Does not soft-close the accounting period.
   */
  async postMonthEndPlClose(
    tenantId: string,
    input: MonthEndPlCloseRequest,
  ): Promise<GlJournalDto> {
    const year = Number(input.year);
    const month = Number(input.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('finance.yearEnd.yearRange');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('finance.monthEnd.monthRange');
    }
    const mm = String(month).padStart(2, '0');
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const entryDate = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
    return this.dataSource.transaction(async (manager) => {
      // Prevent closing an earlier month after a later month. Requiring every
      // prior month would block a first-time close of the current month, so
      // only reject backwards closes that would double-transfer P&L.
      const laterCloses = await manager.getRepository(GlJournalEntity).find({
        where: {
          tenantId,
          sourceType: 'month_end_pl_close',
          status: GlJournalStatus.POSTED,
        },
        select: ['sourceId'],
      });
      const currentKey = `${year}-${mm}`;
      const laterClosed = laterCloses
        .map((row) => String(row.sourceId ?? ''))
        .find(
          (key) =>
            key.startsWith(`${year}-`) &&
            key > currentKey,
        );
      if (laterClosed) {
        throw new BadRequestException({
          message: 'finance.monthEnd.laterMonthClosed',
          args: { month: laterClosed },
        });
      }
      await this.accountingPeriods.lockPeriodForDate(
        tenantId,
        entryDate,
        manager,
      );
      const dto = await this.postPlCloseToCurrentYearProfit(
        tenantId,
        {
          sourceType: 'month_end_pl_close',
          sourceId: `${year}-${mm}`,
          entryDate,
          memo: `Month-end P&L close ${year}-${mm}`,
          allowEmptySkip: false,
        },
        manager,
      );
      if (!dto) {
        throw new BadRequestException('finance.plClose.nothingToClose');
      }
      return dto;
    });
  }

  /** Zero REVENUE/EXPENSE into 3103 (本年利润). */
  private async postPlCloseToCurrentYearProfit(
    tenantId: string,
    opts: {
      sourceType: string;
      sourceId: string;
      entryDate: string;
      memo: string;
      allowEmptySkip: boolean;
    },
    manager: EntityManager,
  ): Promise<GlJournalDto | null> {
    const { sourceType, sourceId, entryDate, memo, allowEmptySkip } = opts;
    const journals = manager.getRepository(GlJournalEntity);
    const closeJournalsQb = () =>
      journals
        .createQueryBuilder('j')
        .where('j.tenantId = :tenantId', { tenantId })
        .andWhere('j.sourceType = :sourceType', { sourceType })
        .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
        .andWhere('(j.sourceId = :sourceId OR j.sourceId LIKE :prefix)', {
          sourceId,
          prefix: `${sourceId}#%`,
        });

    const existing = await closeJournalsQb()
      .orderBy('j.createdAt', 'DESC')
      .getOne();

    const { items: balances } = await this.cashFlow.getAccountBalances(
      tenantId,
      { asOf: entryDate },
      manager,
    );
    const currentYearProfit = await this.coa.requireAccountByCode(
      tenantId,
      '3103',
      manager,
    );
    const lines: JournalLineInput[] = [];
    let profitDebit = 0;
    let profitCredit = 0;

    for (const row of balances) {
      if (Math.abs(row.balance) < 1e-9) continue;
      if (row.type === GlAccountType.REVENUE) {
        const amt = round4(Math.abs(row.balance));
        if (row.balance < 0) {
          lines.push({ accountId: row.accountId, debit: amt });
          profitCredit = round4(profitCredit + amt);
        } else {
          lines.push({ accountId: row.accountId, credit: amt });
          profitDebit = round4(profitDebit + amt);
        }
      } else if (row.type === GlAccountType.EXPENSE) {
        const amt = round4(Math.abs(row.balance));
        if (row.balance > 0) {
          lines.push({ accountId: row.accountId, credit: amt });
          profitDebit = round4(profitDebit + amt);
        } else {
          lines.push({ accountId: row.accountId, debit: amt });
          profitCredit = round4(profitCredit + amt);
        }
      }
    }

    if (lines.length === 0) {
      if (existing) {
        const existingLines = await manager
          .getRepository(GlJournalLineEntity)
          .find({
            where: { journalId: existing.id, tenantId },
            order: { createdAt: 'ASC' },
          });
        return this.journals.toJournalDto(existing, existingLines);
      }
      if (allowEmptySkip) return null;
      throw new BadRequestException('finance.plClose.nothingToClose');
    }
    if (profitDebit > 1e-9) {
      lines.push({ accountId: currentYearProfit.id, debit: profitDebit });
    }
    if (profitCredit > 1e-9) {
      lines.push({ accountId: currentYearProfit.id, credit: profitCredit });
    }

    const closeCount = await closeJournalsQb().getCount();
    const journalSourceId =
      closeCount === 0 ? sourceId : `${sourceId}#${closeCount}`;
    return this.postCloseJournalOrRace(
      tenantId,
      {
        sourceType,
        sourceId: journalSourceId,
        memo,
        entryDate,
        lines,
      },
      manager,
    );
  }

  /** Transfer 3103 balance into 3104 (未分配利润). */
  private async postYearEndToRetained(
    tenantId: string,
    opts: { year: string; entryDate: string },
    manager: EntityManager,
  ): Promise<GlJournalDto | null> {
    const sourceType = 'year_end_to_retained';
    const sourceId = opts.year;
    const journals = manager.getRepository(GlJournalEntity);
    const transferQb = () =>
      journals
        .createQueryBuilder('j')
        .where('j.tenantId = :tenantId', { tenantId })
        .andWhere('j.sourceType = :sourceType', { sourceType })
        .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
        .andWhere('(j.sourceId = :sourceId OR j.sourceId LIKE :prefix)', {
          sourceId,
          prefix: `${sourceId}#%`,
        });

    const existing = await transferQb()
      .orderBy('j.createdAt', 'DESC')
      .getOne();

    const currentYearProfit = await this.coa.requireAccountByCode(
      tenantId,
      '3103',
      manager,
    );
    const retained = await this.coa.requireAccountByCode(tenantId, '3104', manager);
    const { items: balances } = await this.cashFlow.getAccountBalances(
      tenantId,
      { asOf: opts.entryDate },
      manager,
    );
    const cyBalance =
      balances.find((row) => row.accountId === currentYearProfit.id)?.balance ??
      0;
    const lines = buildYearEndToRetainedLines({
      currentYearProfitAccountId: currentYearProfit.id,
      retainedEarningsAccountId: retained.id,
      currentYearProfitBalance: cyBalance,
    });

    if (lines.length === 0) {
      if (existing) {
        const existingLines = await manager
          .getRepository(GlJournalLineEntity)
          .find({
            where: { journalId: existing.id, tenantId },
            order: { createdAt: 'ASC' },
          });
        return this.journals.toJournalDto(existing, existingLines);
      }
      return null;
    }

    const transferCount = await transferQb().getCount();
    const journalSourceId =
      transferCount === 0 ? sourceId : `${sourceId}#${transferCount}`;
    return this.postCloseJournalOrRace(
      tenantId,
      {
        sourceType,
        sourceId: journalSourceId,
        memo: `Year-end transfer to retained ${sourceId}`,
        entryDate: opts.entryDate,
        lines,
      },
      manager,
    );
  }

  private async postCloseJournalOrRace(
    tenantId: string,
    input: {
      sourceType: string;
      sourceId: string;
      memo: string;
      entryDate: string;
      lines: JournalLineInput[];
    },
    manager: EntityManager,
  ): Promise<GlJournalDto> {
    const journals = manager.getRepository(GlJournalEntity);
    const posted = await this.journals.postBalancedJournal(tenantId, input, manager);
    if (!posted) {
      const raced = await journals.findOne({
        where: {
          tenantId,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          status: GlJournalStatus.POSTED,
        },
      });
      if (!raced) {
        throw new BadRequestException('finance.plClose.failed');
      }
      const racedLines = await manager.getRepository(GlJournalLineEntity).find({
        where: { journalId: raced.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      return this.journals.toJournalDto(raced, racedLines);
    }
    const postedLines = await manager.getRepository(GlJournalLineEntity).find({
      where: { journalId: posted.id, tenantId },
      order: { createdAt: 'ASC' },
    });
    return this.journals.toJournalDto(posted, postedLines);
  }

  /**
   * Preview unrealized FX on open foreign AR/AP vs optional closing rates.
   */
  async getFxExposure(
    tenantId: string,
    query: {
      asOf?: string;
      rates?: Array<{ currency: string; rate: number | string }>;
    } = {},
  ): Promise<FxExposureDto> {
    const asOf = query.asOf
      ? requireIsoDate(query.asOf, 'asOf')
      : toIsoDateOnly(new Date());
    const baseCurrency = await this.coa.requireBaseCurrency(tenantId);
    let closingRates = new Map<string, number>();
    try {
      if (query.rates?.length) {
        closingRates = parseClosingRates(query.rates);
      }
    } catch (err) {
      rethrowUtilError(err);
    }

    const { arDocs, apDocs } = await this.loadOpenForeignMonetaryDocs(
      tenantId,
      baseCurrency,
      undefined,
      asOf,
    );
    const cashLines = await this.loadForeignCashExposureLines(
      tenantId,
      baseCurrency,
      asOf,
      closingRates,
    );
    return this.buildFxExposureDto({
      asOf,
      baseCurrency,
      arDocs,
      apDocs,
      cashLines,
      closingRates,
      priorAr: await this.sumFxRevalNetOnAccount(tenantId, '1122', asOf),
      priorAp: await this.sumFxRevalNetOnAccount(tenantId, '2202', asOf),
    });
  }

  /**
   * Month-end unrealized FX revaluation: adjust 1122/2202 vs 6603 to closing rates.
   * Idempotent per YYYY-MM via sourceId suffix when re-run.
   */
  async postFxRevaluation(
    tenantId: string,
    input: FxRevaluationRequest,
  ): Promise<GlJournalDto> {
    let entryDate: string;
    let closingRates: Map<string, number>;
    try {
      entryDate = monthEndIsoDate(input.year, input.month);
      if (!Array.isArray(input.rates) || input.rates.length === 0) {
        throw new Error('finance.fxReval.ratesRequired');
      }
      closingRates = parseClosingRates(input.rates);
    } catch (err) {
      rethrowUtilError(err);
    }

    const sourceType = 'fx_revaluation';
    const sourceId = `${input.year}-${String(input.month).padStart(2, '0')}`;
    const baseCurrency = await this.coa.requireBaseCurrency(tenantId);

    return this.dataSource.transaction(async (manager) => {
      await this.accountingPeriods.lockPeriodForDate(
        tenantId,
        entryDate,
        manager,
      );

      const { arDocs, apDocs } = await this.loadOpenForeignMonetaryDocs(
        tenantId,
        baseCurrency,
        manager,
        entryDate,
      );
      const priorAr = await this.sumFxRevalNetOnAccount(
        tenantId,
        '1122',
        entryDate,
        manager,
      );
      const priorAp = await this.sumFxRevalNetOnAccount(
        tenantId,
        '2202',
        entryDate,
        manager,
      );

      const arSum = sumForeignExposureBase(arDocs, baseCurrency, closingRates);
      const apSum = sumForeignExposureBase(apDocs, baseCurrency, closingRates);
      const cashLines = await this.loadForeignCashExposureLines(
        tenantId,
        baseCurrency,
        entryDate,
        closingRates,
        manager,
      );
      const missing = [
        ...new Set([
          ...arSum.missingCurrencies,
          ...apSum.missingCurrencies,
          ...cashLines
            .filter((row) => row.atClosingRateBase == null)
            .map((row) => row.currency),
        ]),
      ].sort();
      if (missing.length > 0) {
        throw new BadRequestException({
          message: 'finance.fxReval.missingRates',
          args: { currencies: missing.join(', ') },
        });
      }

      const arDelta = fxRevaluationDelta({
        atInvoiceRate: arSum.atInvoiceRate,
        atClosingRate: arSum.atClosingRate,
        priorRevalNet: priorAr,
      });
      // AP docs use sign -1 in exposure sums (credit-balance convention via negative).
      // Monetary liability account 2202: increasing liability → credit (negative debit−credit).
      // apSum values are already signed negative for AP invoices; delta on 2202 book
      // (debit−credit) equals the exposure delta directly.
      const apDelta = fxRevaluationDelta({
        atInvoiceRate: apSum.atInvoiceRate,
        atClosingRate: apSum.atClosingRate,
        priorRevalNet: priorAp,
      });
      const cashDeltaTotal = round4(
        cashLines.reduce(
          (sum, row) => round4(sum + (row.delta ?? 0)),
          0,
        ),
      );

      if (
        Math.abs(arDelta) < 1e-9 &&
        Math.abs(apDelta) < 1e-9 &&
        Math.abs(cashDeltaTotal) < 1e-9
      ) {
        throw new BadRequestException('finance.fxReval.nothingToPost');
      }

      const ar = await this.coa.requireAccountByCode(tenantId, '1122', manager);
      const ap = await this.coa.requireAccountByCode(tenantId, '2202', manager);
      const fxPl = await this.coa.requireAccountByCode(tenantId, '6603', manager);

      const lines: JournalLineInput[] = [];
      // AR asset: positive delta → debit AR / credit 6603 (gain); negative → opposite (loss).
      if (arDelta > 1e-9) {
        lines.push({ accountId: ar.id, debit: arDelta });
        lines.push({ accountId: fxPl.id, credit: arDelta });
      } else if (arDelta < -1e-9) {
        const amt = round4(Math.abs(arDelta));
        lines.push({ accountId: ar.id, credit: amt });
        lines.push({ accountId: fxPl.id, debit: amt });
      }
      // AP: apDelta is in debit−credit space. Positive apDelta means we need more
      // debit on 2202 (less liability / gain). Negative → more credit (loss).
      if (apDelta > 1e-9) {
        lines.push({ accountId: ap.id, debit: apDelta });
        lines.push({ accountId: fxPl.id, credit: apDelta });
      } else if (apDelta < -1e-9) {
        const amt = round4(Math.abs(apDelta));
        lines.push({ accountId: ap.id, credit: amt });
        lines.push({ accountId: fxPl.id, debit: amt });
      }
      // Foreign cash: positive delta → debit cash / credit 6603 (base-only lines).
      for (const cash of cashLines) {
        const delta = cash.delta ?? 0;
        if (Math.abs(delta) < 1e-9) continue;
        if (delta > 0) {
          lines.push({ accountId: cash.accountId, debit: delta });
          lines.push({ accountId: fxPl.id, credit: delta });
        } else {
          const amt = round4(Math.abs(delta));
          lines.push({ accountId: cash.accountId, credit: amt });
          lines.push({ accountId: fxPl.id, debit: amt });
        }
      }

      const journals = manager.getRepository(GlJournalEntity);
      const closeCount = await journals
        .createQueryBuilder('j')
        .where('j.tenantId = :tenantId', { tenantId })
        .andWhere('j.sourceType = :sourceType', { sourceType })
        .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
        .andWhere('(j.sourceId = :sourceId OR j.sourceId LIKE :prefix)', {
          sourceId,
          prefix: `${sourceId}#%`,
        })
        .getCount();
      const journalSourceId =
        closeCount === 0 ? sourceId : `${sourceId}#${closeCount}`;

      const posted = await this.journals.postBalancedJournal(
        tenantId,
        {
          sourceType,
          sourceId: journalSourceId,
          memo: `FX revaluation ${sourceId}`,
          entryDate,
          lines,
        },
        manager,
      );
      if (!posted) {
        throw new BadRequestException('finance.fxReval.failed');
      }
      const postedLines = await manager.getRepository(GlJournalLineEntity).find({
        where: { journalId: posted.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      return this.journals.toJournalDto(posted, postedLines);
    });
  }

  private async loadOpenForeignMonetaryDocs(
    tenantId: string,
    baseCurrency: string,
    manager?: EntityManager,
    asOf?: string,
  ): Promise<{ arDocs: FxOpenDoc[]; apDocs: FxOpenDoc[] }> {
    const openInvoiceStatuses = [
      SalesInvoiceStatus.ISSUED,
      SalesInvoiceStatus.PARTIALLY_PAID,
    ];
    const openBillStatuses = [
      PurchaseInvoiceStatus.ISSUED,
      PurchaseInvoiceStatus.PARTIALLY_PAID,
    ];
    const openCnStatuses = [
      SalesCreditNoteStatus.ISSUED,
      SalesCreditNoteStatus.PARTIALLY_PAID,
    ];
    const openDnStatuses = [
      PurchaseDebitNoteStatus.ISSUED,
      PurchaseDebitNoteStatus.PARTIALLY_PAID,
    ];

    const salesInvoices = manager
      ? manager.getRepository(SalesInvoiceEntity)
      : this.dataSource.getRepository(SalesInvoiceEntity);
    const purchaseInvoices = manager
      ? manager.getRepository(PurchaseInvoiceEntity)
      : this.dataSource.getRepository(PurchaseInvoiceEntity);
    const creditNotes = manager
      ? manager.getRepository(SalesCreditNoteEntity)
      : this.dataSource.getRepository(SalesCreditNoteEntity);
    const debitNotes = manager
      ? manager.getRepository(PurchaseDebitNoteEntity)
      : this.dataSource.getRepository(PurchaseDebitNoteEntity);

    const issuedOnOrBefore = asOf
      ? { issuedAt: LessThanOrEqual(new Date(`${asOf}T23:59:59.999Z`)) }
      : {};
    const [si, pi, cn, dn] = await Promise.all([
      salesInvoices.find({
        where: {
          tenantId,
          status: In(openInvoiceStatuses),
          ...issuedOnOrBefore,
        },
      }),
      purchaseInvoices.find({
        where: {
          tenantId,
          status: In(openBillStatuses),
          ...issuedOnOrBefore,
        },
      }),
      creditNotes.find({
        where: {
          tenantId,
          status: In(openCnStatuses),
          ...issuedOnOrBefore,
        },
      }),
      debitNotes.find({
        where: {
          tenantId,
          status: In(openDnStatuses),
          ...issuedOnOrBefore,
        },
      }),
    ]);

    const arDocs: FxOpenDoc[] = [];
    for (const row of si) {
      const open = round4(Number(row.totalAmount) - Number(row.paidAmount));
      if (open <= 1e-9) continue;
      if ((row.currency || baseCurrency) === baseCurrency) continue;
      arDocs.push({
        currency: row.currency,
        openAmount: open,
        exchangeRate: Number(row.exchangeRate ?? 1),
        sign: 1,
      });
    }
    for (const row of cn) {
      const open = round4(Number(row.totalAmount) - Number(row.paidAmount));
      if (open <= 1e-9) continue;
      if ((row.currency || baseCurrency) === baseCurrency) continue;
      arDocs.push({
        currency: row.currency,
        openAmount: open,
        exchangeRate: Number(row.exchangeRate ?? 1),
        sign: -1,
      });
    }

    const apDocs: FxOpenDoc[] = [];
    for (const row of pi) {
      const open = round4(Number(row.totalAmount) - Number(row.paidAmount));
      if (open <= 1e-9) continue;
      if ((row.currency || baseCurrency) === baseCurrency) continue;
      // Liability: store as negative exposure so debit−credit deltas align with 2202.
      apDocs.push({
        currency: row.currency,
        openAmount: open,
        exchangeRate: Number(row.exchangeRate ?? 1),
        sign: -1,
      });
    }
    for (const row of dn) {
      const open = round4(Number(row.totalAmount) - Number(row.paidAmount));
      if (open <= 1e-9) continue;
      if ((row.currency || baseCurrency) === baseCurrency) continue;
      apDocs.push({
        currency: row.currency,
        openAmount: open,
        exchangeRate: Number(row.exchangeRate ?? 1),
        sign: 1,
      });
    }

    return { arDocs, apDocs };
  }

  /** Net debit−credit of POSTED fx_revaluation lines on an account through asOf. */
  private async sumFxRevalNetOnAccount(
    tenantId: string,
    accountCode: string,
    asOf: string,
    manager?: EntityManager,
  ): Promise<number> {
    await this.coa.ensureDefaultAccounts(tenantId, manager);
    const account = await this.coa.requireAccountByCode(
      tenantId,
      accountCode,
      manager,
    );
    const linesRepo = manager
      ? manager.getRepository(GlJournalLineEntity)
      : this.dataSource.getRepository(GlJournalLineEntity);
    const row: { debitTotal?: string; creditTotal?: string } | undefined =
      await linesRepo
        .createQueryBuilder('line')
        .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
        .select('COALESCE(SUM(line.debit), 0)', 'debitTotal')
        .addSelect('COALESCE(SUM(line.credit), 0)', 'creditTotal')
        .where('line.tenantId = :tenantId', { tenantId })
        .andWhere('line.accountId = :accountId', { accountId: account.id })
        .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
        .andWhere('j.sourceType = :sourceType', {
          sourceType: 'fx_revaluation',
        })
        .andWhere('j.entryDate <= :asOf', { asOf })
        .getRawOne();
    return round4(
      (Number(row?.debitTotal) || 0) - (Number(row?.creditTotal) || 0),
    );
  }

  private buildFxExposureDto(input: {
    asOf: string;
    baseCurrency: string;
    arDocs: FxOpenDoc[];
    apDocs: FxOpenDoc[];
    cashLines: FxExposureDto['cash']['lines'];
    closingRates: Map<string, number>;
    priorAr: number;
    priorAp: number;
  }): FxExposureDto {
    const hasRates = input.closingRates.size > 0;
    const arSum = sumForeignExposureBase(
      input.arDocs,
      input.baseCurrency,
      input.closingRates,
    );
    const apSum = sumForeignExposureBase(
      input.apDocs,
      input.baseCurrency,
      input.closingRates,
    );
    const cashMissing = input.cashLines
      .filter((row) => hasRates && row.atClosingRateBase == null)
      .map((row) => row.currency);
    const missing = [
      ...new Set([
        ...arSum.missingCurrencies,
        ...apSum.missingCurrencies,
        ...cashMissing,
      ]),
    ].sort();

    const lineMap = (
      docs: FxOpenDoc[],
    ): FxExposureDto['ar']['lines'] => {
      const byCurrency = new Map<
        string,
        { open: number; atInv: number; atClose: number | null }
      >();
      for (const doc of docs) {
        const currency = assertValidCurrency(doc.currency);
        if (currency === input.baseCurrency) continue;
        const open = Number(doc.openAmount) * doc.sign;
        if (Math.abs(open) < 1e-9) continue;
        const bucket = byCurrency.get(currency) ?? {
          open: 0,
          atInv: 0,
          atClose: hasRates ? 0 : null,
        };
        bucket.open = round4(bucket.open + open);
        bucket.atInv = round4(
          bucket.atInv + toBase(doc.openAmount, doc.exchangeRate) * doc.sign,
        );
        if (hasRates) {
          const rate = input.closingRates.get(currency);
          if (rate != null) {
            bucket.atClose = round4(
              (bucket.atClose ?? 0) + toBase(doc.openAmount, rate) * doc.sign,
            );
          }
        }
        byCurrency.set(currency, bucket);
      }
      return [...byCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, row]) => ({
          currency,
          openDocAmount: row.open,
          atInvoiceRateBase: row.atInv,
          atClosingRateBase: row.atClose,
        }));
    };

    const arDelta = hasRates
      ? fxRevaluationDelta({
          atInvoiceRate: arSum.atInvoiceRate,
          atClosingRate: arSum.atClosingRate,
          priorRevalNet: input.priorAr,
        })
      : null;
    const apDelta = hasRates
      ? fxRevaluationDelta({
          atInvoiceRate: apSum.atInvoiceRate,
          atClosingRate: apSum.atClosingRate,
          priorRevalNet: input.priorAp,
        })
      : null;

    const cashAtBook = round4(
      input.cashLines.reduce(
        (sum, row) => round4(sum + row.baseBalance),
        0,
      ),
    );
    const cashAtClose = hasRates
      ? round4(
          input.cashLines.reduce(
            (sum, row) => round4(sum + (row.atClosingRateBase ?? 0)),
            0,
          ),
        )
      : null;
    const cashDelta = hasRates
      ? round4(
          input.cashLines.reduce(
            (sum, row) => round4(sum + (row.delta ?? 0)),
            0,
          ),
        )
      : null;

    return {
      asOf: input.asOf,
      baseCurrency: input.baseCurrency,
      ar: {
        atInvoiceRate: arSum.atInvoiceRate,
        atClosingRate: hasRates ? arSum.atClosingRate : null,
        priorRevalNet: input.priorAr,
        delta: arDelta,
        lines: lineMap(input.arDocs),
      },
      ap: {
        atInvoiceRate: apSum.atInvoiceRate,
        atClosingRate: hasRates ? apSum.atClosingRate : null,
        priorRevalNet: input.priorAp,
        delta: apDelta,
        lines: lineMap(input.apDocs),
      },
      cash: {
        atBookBase: cashAtBook,
        atClosingRate: cashAtClose,
        delta: cashDelta,
        lines: input.cashLines,
      },
      missingCurrencies: missing,
    };
  }

  private async loadForeignCashExposureLines(
    tenantId: string,
    baseCurrency: string,
    asOf: string,
    closingRates: Map<string, number>,
    manager?: EntityManager,
  ): Promise<FxExposureDto['cash']['lines']> {
    const { items: balances } = await this.cashFlow.getAccountBalances(
      tenantId,
      { asOf },
      manager,
    );
    const hasRates = closingRates.size > 0;
    const lines: FxExposureDto['cash']['lines'] = [];
    for (const row of balances) {
      if (row.type !== GlAccountType.ASSET) continue;
      if (!row.currency || row.currency === baseCurrency) continue;
      const foreignBalance = row.foreignBalance ?? 0;
      if (Math.abs(foreignBalance) < 1e-9 && Math.abs(row.balance) < 1e-9) {
        continue;
      }
      const rate = closingRates.get(row.currency);
      const atClosing =
        hasRates && rate != null ? toBase(foreignBalance, rate) : null;
      const delta =
        hasRates && rate != null
          ? cashFxRevaluationDelta({
              foreignBalance,
              baseBalance: row.balance,
              closingRate: rate,
            })
          : null;
      lines.push({
        accountId: row.accountId,
        accountCode: row.code,
        currency: row.currency,
        foreignBalance: round4(foreignBalance),
        baseBalance: row.balance,
        atClosingRateBase: atClosing,
        delta,
      });
    }
    return lines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  }
}
