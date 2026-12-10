import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  GlAccountType,
  GlJournalStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  CashFlowStatementDto,
  CreateGlAccountRequest,
  CreateGlJournalRequest,
  CreateTaxRateRequest,
  GlAccountBalanceDto,
  GlAccountBalancesQuery,
  GlAccountDto,
  GlJournalDto,
  GlJournalLineDto,
  ListGlJournalsQuery,
  PageMeta,
  ReverseGlJournalRequest,
  TaxRateDto,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdateTaxRateRequest,
  MonthEndPlCloseRequest,
  YearEndPlCloseRequest,
} from '@silky/contracts';
import {
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
  TaxRateEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../common/db-error.util.js';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { createReferenceCache } from '../../common/ttl-cache.js';
import {
  AccountingPeriodService,
  requireIsoDate,
  toIsoDateOnly,
} from './accounting-period.service.js';
import {
  applyCashSignedAmount,
  classifyCashFlowSection,
  emptySectionTotals,
  pickCounterpartLine,
} from './cash-flow.util.js';
import {
  assertJournalBalanced,
  normalizeJournalLines as normalizeJournalLineInputs,
  normalizeMemo,
  round4,
  splitInclusiveTax as computeInclusiveTaxSplit,
} from './gl-math.util.js';

const SYSTEM_ACCOUNTS: Array<{
  code: string;
  name: string;
  type: GlAccountType;
}> = [
  { code: '1001', name: '现金/银行存款', type: GlAccountType.ASSET },
  { code: '1122', name: '应收账款', type: GlAccountType.ASSET },
  { code: '2202', name: '应付账款', type: GlAccountType.LIABILITY },
  { code: '2221', name: '应交税费-销项', type: GlAccountType.LIABILITY },
  { code: '2222', name: '应交税费-进项', type: GlAccountType.ASSET },
  { code: '3103', name: '未分配利润', type: GlAccountType.EQUITY },
  { code: '6001', name: '主营业务收入', type: GlAccountType.REVENUE },
  { code: '6401', name: '采购/费用', type: GlAccountType.EXPENSE },
  { code: '6602', name: '管理费用-职工薪酬', type: GlAccountType.EXPENSE },
  { code: '2211', name: '应付职工薪酬', type: GlAccountType.LIABILITY },
];

type JournalLineInput = {
  accountId: string;
  debit?: number;
  credit?: number;
  memo?: string | null;
};

export type TaxSplit = {
  taxRateId: string | null;
  taxAmount: number;
  netAmount: number;
};

@Injectable()
export class GlService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accountingPeriods: AccountingPeriodService,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
    @InjectRepository(TaxRateEntity)
    private readonly taxRates: Repository<TaxRateEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  /** Inclusive totalAmount → tax + net (4dp). No rate → tax 0. */
  splitInclusiveTax(totalAmount: number, rate: number | null | undefined): {
    taxAmount: number;
    netAmount: number;
  } {
    return computeInclusiveTaxSplit(totalAmount, rate);
  }

  async resolveTaxSplit(
    tenantId: string,
    totalAmount: number,
    taxRateId: string | null | undefined,
    manager?: EntityManager,
  ): Promise<TaxSplit> {
    if (!taxRateId) {
      const split = this.splitInclusiveTax(totalAmount, 0);
      return { taxRateId: null, ...split };
    }
    const rates = manager
      ? manager.getRepository(TaxRateEntity)
      : this.taxRates;
    const rate = await rates.findOne({ where: { id: taxRateId, tenantId } });
    if (!rate) {
      throw new BadRequestException('finance.tax.notFound');
    }
    if (!rate.isActive) {
      throw new BadRequestException('finance.tax.inactive');
    }
    const split = this.splitInclusiveTax(totalAmount, Number(rate.rate));
    return { taxRateId: rate.id, ...split };
  }

  async ensureDefaultAccounts(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    const existing = await repo.find({ where: { tenantId } });
    const byCode = new Map(existing.map((row) => [row.code, row]));
    const toCreate: GlAccountEntity[] = [];
    for (const seed of SYSTEM_ACCOUNTS) {
      if (byCode.has(seed.code)) continue;
      toCreate.push(
        repo.create({
          tenantId,
          code: seed.code,
          name: seed.name,
          type: seed.type,
          isPostable: true,
          isSystem: true,
        }),
      );
    }
    if (toCreate.length > 0) {
      await repo.save(toCreate);
    }
  }

  async requireAccountByCode(
    tenantId: string,
    code: string,
    manager?: EntityManager,
  ): Promise<GlAccountEntity> {
    await this.ensureDefaultAccounts(tenantId, manager);
    const repo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    const row = await repo.findOne({ where: { tenantId, code } });
    if (!row) {
      throw new BadRequestException({ message: 'finance.coa.notFoundByCode', args: { code } });
    }
    return row;
  }

  async hasPostedJournal(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repo = manager
      ? manager.getRepository(GlJournalEntity)
      : this.journals;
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
      throw new BadRequestException(
        'finance.journal.cannotCancelDocumentWithPosted',
      );
    }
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

  async postSalesInvoiceIssue(
    tenantId: string,
    invoice: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const ar = await this.requireAccountByCode(tenantId, '1122', manager);
    const revenue = await this.requireAccountByCode(tenantId, '6001', manager);
    const outputVat = await this.requireAccountByCode(tenantId, '2221', manager);
    const lines: JournalLineInput[] = [
      { accountId: ar.id, debit: invoice.totalAmount },
      { accountId: revenue.id, credit: invoice.netAmount },
    ];
    if (invoice.taxAmount > 0) {
      lines.push({ accountId: outputVat.id, credit: invoice.taxAmount });
    }
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_invoice',
        sourceId: invoice.id,
        memo: `Issue sales invoice ${invoice.number}`,
        entryDate: invoice.entryDate,
        lines,
      },
      manager,
    );
  }

  async postPurchaseInvoiceIssue(
    tenantId: string,
    invoice: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const ap = await this.requireAccountByCode(tenantId, '2202', manager);
    const expense = await this.requireAccountByCode(tenantId, '6401', manager);
    const inputVat = await this.requireAccountByCode(tenantId, '2222', manager);
    const lines: JournalLineInput[] = [
      { accountId: expense.id, debit: invoice.netAmount },
      { accountId: ap.id, credit: invoice.totalAmount },
    ];
    if (invoice.taxAmount > 0) {
      lines.push({ accountId: inputVat.id, debit: invoice.taxAmount });
    }
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_invoice',
        sourceId: invoice.id,
        memo: `Issue purchase invoice ${invoice.number}`,
        entryDate: invoice.entryDate,
        lines,
      },
      manager,
    );
  }

  async postSalesCreditNoteIssue(
    tenantId: string,
    note: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const ar = await this.requireAccountByCode(tenantId, '1122', manager);
    const revenue = await this.requireAccountByCode(tenantId, '6001', manager);
    const outputVat = await this.requireAccountByCode(tenantId, '2221', manager);
    const lines: JournalLineInput[] = [
      { accountId: revenue.id, debit: note.netAmount },
      { accountId: ar.id, credit: note.totalAmount },
    ];
    if (note.taxAmount > 0) {
      lines.push({ accountId: outputVat.id, debit: note.taxAmount });
    }
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_credit_note',
        sourceId: note.id,
        memo: `Issue sales credit note ${note.number}`,
        entryDate: note.entryDate,
        lines,
      },
      manager,
    );
  }

  async postPurchaseDebitNoteIssue(
    tenantId: string,
    note: {
      id: string;
      number: string;
      totalAmount: number;
      netAmount: number;
      taxAmount: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const ap = await this.requireAccountByCode(tenantId, '2202', manager);
    const expense = await this.requireAccountByCode(tenantId, '6401', manager);
    const inputVat = await this.requireAccountByCode(tenantId, '2222', manager);
    const lines: JournalLineInput[] = [
      { accountId: ap.id, debit: note.totalAmount },
      { accountId: expense.id, credit: note.netAmount },
    ];
    if (note.taxAmount > 0) {
      lines.push({ accountId: inputVat.id, credit: note.taxAmount });
    }
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_debit_note',
        sourceId: note.id,
        memo: `Issue purchase debit note ${note.number}`,
        entryDate: note.entryDate,
        lines,
      },
      manager,
    );
  }

  async postArReceipt(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      invoiceNumber: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const bank = await this.requireAccountByCode(tenantId, '1001', manager);
    const ar = await this.requireAccountByCode(tenantId, '1122', manager);
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_payment',
        sourceId: payment.id,
        memo: `AR receipt for ${payment.invoiceNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: bank.id, debit: payment.amount },
          { accountId: ar.id, credit: payment.amount },
        ],
      },
      manager,
    );
  }

  /**
   * Accrue payroll on run post: Dr wage expense / Cr wages payable.
   */
  async postPayrollRunAccrual(
    tenantId: string,
    run: {
      id: string;
      number: string;
      year: number;
      month: number;
      grossPay: number;
    },
    manager: EntityManager,
  ): Promise<void> {
    const gross = round4(Number(run.grossPay));
    if (!(gross > 0)) {
      throw new BadRequestException('finance.gl.payrollGrossMustBePositive');
    }
    const expense = await this.requireAccountByCode(tenantId, '6602', manager);
    const payable = await this.requireAccountByCode(tenantId, '2211', manager);
    const lastDay = new Date(Date.UTC(run.year, run.month, 0)).getUTCDate();
    const entryDate = `${run.year}-${String(run.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'payroll_run',
        sourceId: run.id,
        memo: `Post payroll ${run.number}`,
        entryDate,
        lines: [
          { accountId: expense.id, debit: gross },
          { accountId: payable.id, credit: gross },
        ],
      },
      manager,
    );
  }

  /**
   * Clear wages payable on payroll payout: Dr 2211 / Cr 1001.
   */
  async postPayrollRunPayout(
    tenantId: string,
    run: {
      id: string;
      number: string;
      grossPay: number;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const gross = round4(Number(run.grossPay));
    if (!(gross > 0)) {
      throw new BadRequestException(
        'finance.gl.payrollPayoutGrossMustBePositive',
      );
    }
    const payable = await this.requireAccountByCode(tenantId, '2211', manager);
    const bank = await this.requireAccountByCode(tenantId, '1001', manager);
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'payroll_run_payout',
        sourceId: run.id,
        memo: `Payroll payout ${run.number}`,
        entryDate: run.entryDate,
        lines: [
          { accountId: payable.id, debit: gross },
          { accountId: bank.id, credit: gross },
        ],
      },
      manager,
    );
  }

  async postApPayment(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      invoiceNumber: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const bank = await this.requireAccountByCode(tenantId, '1001', manager);
    const ap = await this.requireAccountByCode(tenantId, '2202', manager);
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_payment',
        sourceId: payment.id,
        memo: `AP payment for ${payment.invoiceNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: ap.id, debit: payment.amount },
          { accountId: bank.id, credit: payment.amount },
        ],
      },
      manager,
    );
  }

  async postCreditNoteRefund(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      noteNumber: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const bank = await this.requireAccountByCode(tenantId, '1001', manager);
    const ar = await this.requireAccountByCode(tenantId, '1122', manager);
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'sales_credit_note_payment',
        sourceId: payment.id,
        memo: `Credit note refund for ${payment.noteNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: ar.id, debit: payment.amount },
          { accountId: bank.id, credit: payment.amount },
        ],
      },
      manager,
    );
  }

  async postDebitNoteSettlement(
    tenantId: string,
    payment: {
      id: string;
      amount: number;
      noteNumber: string;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<void> {
    const bank = await this.requireAccountByCode(tenantId, '1001', manager);
    const ap = await this.requireAccountByCode(tenantId, '2202', manager);
    await this.postBalancedJournal(
      tenantId,
      {
        sourceType: 'purchase_debit_note_payment',
        sourceId: payment.id,
        memo: `Debit note settlement for ${payment.noteNumber}`,
        entryDate: payment.entryDate,
        lines: [
          { accountId: bank.id, debit: payment.amount },
          { accountId: ap.id, credit: payment.amount },
        ],
      },
      manager,
    );
  }

  // --- Tax rates ---

  async listTaxRates(tenantId: string): Promise<TaxRateDto[]> {
    return this.referenceCache.getOrLoad(`tax-rates:${tenantId}`, async () => {
      const rows = await this.taxRates.find({
        where: { tenantId },
        order: { code: 'ASC' },
      });
      return rows.map((row) => this.toTaxRateDto(row));
    });
  }

  async createTaxRate(
    tenantId: string,
    input: CreateTaxRateRequest,
  ): Promise<TaxRateDto> {
    const code = this.requireCode(input.code);
    const name = this.requireName(input.name);
    const rate = this.requireRate(input.rate);
    const savedDto = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(TaxRateEntity);
      const dup = await repo.findOne({ where: { tenantId, code } });
      if (dup) {
        throw new BadRequestException({ message: 'finance.tax.codeExists', args: { code: code } });
      }
      const isDefault = Boolean(input.isDefault);
      if (isDefault) {
        await this.clearDefaultTaxRates(tenantId, repo);
      }
      const saved = await repo.save(
        repo.create({
          tenantId,
          code,
          name,
          rate: String(rate),
          isDefault,
          isActive: input.isActive !== false,
        }),
      );
      return this.toTaxRateDto(saved);
    });
    this.referenceCache.deletePrefix(`tax-rates:${tenantId}`);
    return savedDto;
  }

  async updateTaxRate(
    tenantId: string,
    id: string,
    input: UpdateTaxRateRequest,
  ): Promise<TaxRateDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.rate === undefined &&
      input.isDefault === undefined &&
      input.isActive === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const savedDto = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(TaxRateEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.tax.notFound');
      }
      if (input.code !== undefined) {
        const code = this.requireCode(input.code);
        const dup = await repo.findOne({ where: { tenantId, code } });
        if (dup && dup.id !== row.id) {
          throw new BadRequestException({ message: 'finance.tax.codeExists', args: { code: code } });
        }
        row.code = code;
      }
      if (input.name !== undefined) {
        row.name = this.requireName(input.name);
      }
      if (input.rate !== undefined) {
        row.rate = String(this.requireRate(input.rate));
      }
      if (input.isActive !== undefined) {
        row.isActive = Boolean(input.isActive);
      }
      if (input.isDefault === true) {
        await this.clearDefaultTaxRates(tenantId, repo);
        row.isDefault = true;
      } else if (input.isDefault === false) {
        row.isDefault = false;
      }
      return this.toTaxRateDto(await repo.save(row));
    });
    this.referenceCache.deletePrefix(`tax-rates:${tenantId}`);
    return savedDto;
  }

  async deleteTaxRate(tenantId: string, id: string): Promise<void> {
    const row = await this.taxRates.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.tax.notFound');
    }
    await this.taxRates.remove(row);
    this.referenceCache.deletePrefix(`tax-rates:${tenantId}`);
  }

  // --- Chart of accounts ---

  async listAccounts(tenantId: string): Promise<GlAccountDto[]> {
    return this.referenceCache.getOrLoad(`gl-accounts:${tenantId}`, async () => {
      await this.ensureDefaultAccounts(tenantId);
      const rows = await this.accounts.find({
        where: { tenantId },
        order: { code: 'ASC' },
      });
      return rows.map((row) => this.toAccountDto(row));
    });
  }

  async createAccount(
    tenantId: string,
    input: CreateGlAccountRequest,
  ): Promise<GlAccountDto> {
    await this.ensureDefaultAccounts(tenantId);
    const code = this.requireCode(input.code);
    const name = this.requireName(input.name);
    const type = this.requireAccountType(input.type);
    const dup = await this.accounts.findOne({ where: { tenantId, code } });
    if (dup) {
      throw new BadRequestException({ message: 'finance.coa.codeExists', args: { code: code } });
    }
    const saved = await this.accounts.save(
      this.accounts.create({
        tenantId,
        code,
        name,
        type,
        isPostable: input.isPostable !== false,
        isSystem: false,
      }),
    );
    this.referenceCache.deletePrefix(`gl-accounts:${tenantId}`);
    return this.toAccountDto(saved);
  }

  async updateAccount(
    tenantId: string,
    id: string,
    input: UpdateGlAccountRequest,
  ): Promise<GlAccountDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.type === undefined &&
      input.isPostable === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const row = await this.accounts.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.coa.notFound');
    }
    if (row.isSystem && (input.code !== undefined || input.type !== undefined)) {
      throw new BadRequestException('finance.coa.cannotChangeSystemCodeType');
    }
    if (input.code !== undefined) {
      const code = this.requireCode(input.code);
      const dup = await this.accounts.findOne({ where: { tenantId, code } });
      if (dup && dup.id !== row.id) {
        throw new BadRequestException({ message: 'finance.coa.codeExists', args: { code: code } });
      }
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = this.requireName(input.name);
    }
    if (input.type !== undefined) {
      const nextType = this.requireAccountType(input.type);
      if (nextType !== row.type) {
        const postedUsage = await this.journalLines
          .createQueryBuilder('line')
          .innerJoin(
            GlJournalEntity,
            'journal',
            'journal.id = line.journalId AND journal.tenantId = line.tenantId',
          )
          .where('line.tenantId = :tenantId', { tenantId })
          .andWhere('line.accountId = :accountId', { accountId: row.id })
          .andWhere('journal.status = :status', {
            status: GlJournalStatus.POSTED,
          })
          .getOne();
        if (postedUsage) {
          throw new BadRequestException(
            'finance.coa.cannotChangeTypeWhenPosted',
          );
        }
      }
      row.type = nextType;
    }
    if (input.isPostable !== undefined) {
      row.isPostable = Boolean(input.isPostable);
    }
    const saved = await this.accounts.save(row);
    this.referenceCache.deletePrefix(`gl-accounts:${tenantId}`);
    return this.toAccountDto(saved);
  }

  async deleteAccount(tenantId: string, id: string): Promise<void> {
    const row = await this.accounts.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('finance.coa.notFound');
    }
    if (row.isSystem) {
      throw new BadRequestException('finance.coa.cannotDeleteSystem');
    }
    const used = await this.journalLines.findOne({
      where: { tenantId, accountId: row.id },
    });
    if (used) {
      throw new BadRequestException('finance.coa.usedOnJournalLines');
    }
    await this.accounts.remove(row);
    this.referenceCache.deletePrefix(`gl-accounts:${tenantId}`);
  }

  // --- Journals ---

  async listJournals(
    tenantId: string,
    query: ListGlJournalsQuery = {},
  ): Promise<{ items: GlJournalDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.journals
      .createQueryBuilder('j')
      .where('j.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (!Object.values(GlJournalStatus).includes(query.status)) {
        throw new BadRequestException({ message: 'finance.journal.invalidStatus', args: { status: query.status } });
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
    const items = await Promise.all(
      rows.map((row) => this.toJournalDto(row)),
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

  async createJournal(
    tenantId: string,
    input: CreateGlJournalRequest,
  ): Promise<GlJournalDto> {
    await this.ensureDefaultAccounts(tenantId);
    const entryDate = requireIsoDate(input.entryDate, 'entryDate');
    const normalized = this.normalizeLines(input.lines ?? []);
    this.assertBalanced(normalized);
    await this.assertPostableAccounts(tenantId, normalized);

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
      return this.toJournalDto(journal, await linesRepo.find({
        where: { journalId: journal.id, tenantId },
        order: { createdAt: 'ASC' },
      }));
    });
  }

  async updateJournal(
    tenantId: string,
    id: string,
    input: UpdateGlJournalRequest,
  ): Promise<GlJournalDto> {
    if (
      input.memo === undefined &&
      input.lines === undefined &&
      input.entryDate === undefined
    ) {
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
        const normalized = this.normalizeLines(input.lines);
        this.assertBalanced(normalized);
        await this.assertPostableAccounts(tenantId, normalized, manager);
        await linesRepo.delete({ journalId: row.id, tenantId });
        await linesRepo.save(
          normalized.map((line) =>
            linesRepo.create({
              tenantId,
              journalId: row.id,
              accountId: line.accountId,
              debit: String(line.debit),
              credit: String(line.credit),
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

  async postJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const linesRepo = manager.getRepository(GlJournalLineEntity);
      const row = await findOneForUpdate(manager, journals, { id, tenantId });
      if (!row) {
        throw new NotFoundException('finance.journal.notFound');
      }
      if (row.status !== GlJournalStatus.DRAFT) {
        throw new BadRequestException({ message: 'finance.journal.cannotPostStatus', args: { status: row.status } });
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
      await this.accountingPeriods.assertOpenForDate(
        tenantId,
        row.entryDate,
        manager,
      );
      row.status = GlJournalStatus.POSTED;
      row.postedAt = new Date();
      return this.toJournalDto(await journals.save(row), lines);
    });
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
            memo: line.memo,
          }),
        ),
      );
      return this.toJournalDto(reversing, reversingLines);
    });
  }

  /**
   * Year-end P/L close: zero REVENUE/EXPENSE into 3103 as of Dec 31.
   * Idempotent on sourceType=year_end_pl_close + sourceId=year.
   */
  async postYearEndPlClose(
    tenantId: string,
    input: YearEndPlCloseRequest,
  ): Promise<GlJournalDto> {
    const year = Number(input.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('finance.yearEnd.yearRange');
    }
    return this.postPlCloseToRetained(
      tenantId,
      {
        sourceType: 'year_end_pl_close',
        sourceId: String(year),
        entryDate: `${year}-12-31`,
        memo: `Year-end P&L close ${year}`,
      },
    );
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
    return this.postPlCloseToRetained(
      tenantId,
      {
        sourceType: 'month_end_pl_close',
        sourceId: `${year}-${mm}`,
        entryDate,
        memo: `Month-end P&L close ${year}-${mm}`,
      },
    );
  }

  private async postPlCloseToRetained(
    tenantId: string,
    opts: {
      sourceType: string;
      sourceId: string;
      entryDate: string;
      memo: string;
    },
  ): Promise<GlJournalDto> {
    const { sourceType, sourceId, entryDate, memo } = opts;

    return this.dataSource.transaction(async (manager) => {
      const journals = manager.getRepository(GlJournalEntity);
      const existing = await journals.findOne({
        where: {
          tenantId,
          sourceType,
          sourceId,
          status: GlJournalStatus.POSTED,
        },
      });
      if (existing) {
        const lines = await manager.getRepository(GlJournalLineEntity).find({
          where: { journalId: existing.id, tenantId },
          order: { createdAt: 'ASC' },
        });
        return this.toJournalDto(existing, lines);
      }

      const balances = await this.getAccountBalances(tenantId, {
        asOf: entryDate,
      });
      const retained = await this.requireAccountByCode(tenantId, '3103', manager);
      const lines: JournalLineInput[] = [];
      let retainedDebit = 0;
      let retainedCredit = 0;

      for (const row of balances) {
        if (Math.abs(row.balance) < 1e-9) continue;
        if (row.type === GlAccountType.REVENUE) {
          const amt = round4(Math.abs(row.balance));
          if (row.balance < 0) {
            lines.push({ accountId: row.accountId, debit: amt });
            retainedCredit = round4(retainedCredit + amt);
          } else {
            lines.push({ accountId: row.accountId, credit: amt });
            retainedDebit = round4(retainedDebit + amt);
          }
        } else if (row.type === GlAccountType.EXPENSE) {
          const amt = round4(Math.abs(row.balance));
          if (row.balance > 0) {
            lines.push({ accountId: row.accountId, credit: amt });
            retainedDebit = round4(retainedDebit + amt);
          } else {
            lines.push({ accountId: row.accountId, debit: amt });
            retainedCredit = round4(retainedCredit + amt);
          }
        }
      }

      if (lines.length === 0) {
        throw new BadRequestException('finance.plClose.nothingToClose');
      }
      if (retainedDebit > 1e-9) {
        lines.push({ accountId: retained.id, debit: retainedDebit });
      }
      if (retainedCredit > 1e-9) {
        lines.push({ accountId: retained.id, credit: retainedCredit });
      }

      const posted = await this.postBalancedJournal(
        tenantId,
        {
          sourceType,
          sourceId,
          memo,
          entryDate,
          lines,
        },
        manager,
      );
      if (!posted) {
        const raced = await journals.findOne({
          where: {
            tenantId,
            sourceType,
            sourceId,
            status: GlJournalStatus.POSTED,
          },
        });
        if (!raced) {
          throw new BadRequestException('finance.plClose.failed');
        }
        const racedLines = await manager
          .getRepository(GlJournalLineEntity)
          .find({
            where: { journalId: raced.id, tenantId },
            order: { createdAt: 'ASC' },
          });
        return this.toJournalDto(raced, racedLines);
      }
      const postedLines = await manager.getRepository(GlJournalLineEntity).find({
        where: { journalId: posted.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      return this.toJournalDto(posted, postedLines);
    });
  }

  /**
   * Direct-method cash-flow lite from POSTED 1001 lines in [from, to].
   */
  async getCashFlowStatement(
    tenantId: string,
    query: { from: string; to: string },
  ): Promise<CashFlowStatementDto> {
    const from = requireIsoDate(query.from, 'from');
    const to = requireIsoDate(query.to, 'to');
    if (from > to) {
      throw new BadRequestException('finance.cashFlow.fromOnOrBeforeTo');
    }

    await this.ensureDefaultAccounts(tenantId);
    const cash = await this.requireAccountByCode(tenantId, '1001');
    const accounts = await this.accounts.find({ where: { tenantId } });
    const accountById = new Map(accounts.map((row) => [row.id, row]));

    const dayBeforeFrom = (() => {
      const d = new Date(`${from}T00:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return toIsoDateOnly(d);
    })();
    const openingBalances = await this.getAccountBalances(tenantId, {
      asOf: dayBeforeFrom,
    });
    const closingBalances = await this.getAccountBalances(tenantId, {
      asOf: to,
    });
    const openingCash =
      openingBalances.find((row) => row.accountId === cash.id)?.balance ?? 0;
    const closingCash =
      closingBalances.find((row) => row.accountId === cash.id)?.balance ?? 0;

    const cashLines = await this.journalLines
      .createQueryBuilder('line')
      .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.accountId = :cashId', { cashId: cash.id })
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
      const counterpart = pickCounterpartLine(cash.id, journalLines);
      const counterpartAccount = counterpart
        ? accountById.get(counterpart.accountId)
        : null;
      const section = classifyCashFlowSection(
        counterpartAccount?.code,
        counterpartAccount?.type ?? null,
      );
      applyCashSignedAmount(
        totals,
        section,
        round4(Number(cashLine.debit) - Number(cashLine.credit)),
      );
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
      sections.reduce((sum, row) => sum + row.net, 0),
    );

    return {
      from,
      to,
      openingCash: round4(openingCash),
      closingCash: round4(closingCash),
      sections,
      netChange,
    };
  }

  async getAccountBalances(
    tenantId: string,
    query: GlAccountBalancesQuery = {},
  ): Promise<GlAccountBalanceDto[]> {
    await this.ensureDefaultAccounts(tenantId);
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

    const accounts = await this.accounts.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });

    const rows: Array<{
      accountId: string;
      debitTotal: string;
      creditTotal: string;
    }> = await this.journalLines
      .createQueryBuilder('line')
      .innerJoin(GlJournalEntity, 'j', 'j.id = line.journalId')
      .select('line.accountId', 'accountId')
      .addSelect('COALESCE(SUM(line.debit), 0)', 'debitTotal')
      .addSelect('COALESCE(SUM(line.credit), 0)', 'creditTotal')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('j.status = :status', { status: GlJournalStatus.POSTED })
      .andWhere('j.entryDate <= :asOfDate', { asOfDate })
      .groupBy('line.accountId')
      .getRawMany();

    const byAccount = new Map(
      rows.map((row) => [
        row.accountId,
        {
          debitTotal: Number(row.debitTotal) || 0,
          creditTotal: Number(row.creditTotal) || 0,
        },
      ]),
    );

    return accounts.map((account) => {
      const totals = byAccount.get(account.id) ?? {
        debitTotal: 0,
        creditTotal: 0,
      };
      return {
        accountId: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        debitTotal: round4(totals.debitTotal),
        creditTotal: round4(totals.creditTotal),
        balance: round4(totals.debitTotal - totals.creditTotal),
      };
    });
  }

  private async clearDefaultTaxRates(
    tenantId: string,
    repo: Repository<TaxRateEntity>,
  ): Promise<void> {
    const defaults = await repo.find({ where: { tenantId, isDefault: true } });
    for (const row of defaults) {
      row.isDefault = false;
    }
    if (defaults.length > 0) {
      await repo.save(defaults);
    }
  }

  private normalizeLines(
    lines: JournalLineInput[],
  ): Array<{
    accountId: string;
    debit: number;
    credit: number;
    memo: string | null;
  }> {
    try {
      return normalizeJournalLineInputs(lines);
    } catch (err) {
      this.rethrowUtilError(err);
    }
  }

  private rethrowUtilError(err: unknown): never {
    if (err instanceof Error) {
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
    throw new BadRequestException(String(err));
  }

  private assertBalanced(
    lines: Array<{ debit: number; credit: number }>,
  ): void {
    try {
      assertJournalBalanced(lines);
    } catch (err) {
      this.rethrowUtilError(err);
    }
  }

  private async assertPostableAccounts(
    tenantId: string,
    lines: Array<{ accountId: string }>,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    for (const line of lines) {
      const account = await repo.findOne({
        where: { id: line.accountId, tenantId },
      });
      if (!account) {
        throw new BadRequestException({ message: 'finance.coa.notFoundById', args: { accountId: line.accountId } });
      }
      if (!account.isPostable) {
        throw new BadRequestException({ message: 'finance.coa.notPostable', args: { code: account.code } });
      }
    }
  }

  private requireCode(value: string): string {
    const code = String(value || '').trim();
    if (!code || code.length > 32) {
      throw new BadRequestException('finance.codeRequired');
    }
    return code;
  }

  private requireName(value: string): string {
    const name = String(value || '').trim();
    if (!name || name.length > 200) {
      throw new BadRequestException('finance.nameRequired');
    }
    return name;
  }

  private requireRate(value: number): number {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new BadRequestException('finance.tax.rateRange');
    }
    return round6(value);
  }

  private requireAccountType(value: GlAccountType): GlAccountType {
    if (!Object.values(GlAccountType).includes(value)) {
      throw new BadRequestException({ message: 'finance.coa.invalidType', args: { type: value } });
    }
    return value;
  }

  private normalizeMemo(value: string | null | undefined): string | null {
    try {
      return normalizeMemo(value);
    } catch (err) {
      this.rethrowUtilError(err);
    }
  }

  private toTaxRateDto(row: TaxRateEntity): TaxRateDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      rate: Number(row.rate),
      isDefault: row.isDefault,
      isActive: row.isActive,
    };
  }

  private toAccountDto(row: GlAccountEntity): GlAccountDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      type: row.type,
      isPostable: row.isPostable,
      isSystem: row.isSystem,
    };
  }

  private async toJournalDto(
    row: GlJournalEntity,
    lines?: GlJournalLineEntity[],
  ): Promise<GlJournalDto> {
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
      memo: row.memo,
    };
  }
}

function round6(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}
