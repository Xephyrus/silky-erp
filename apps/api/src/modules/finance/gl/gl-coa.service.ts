import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { GlAccountType, GlJournalStatus, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreateGlAccountRequest,
  CreateTaxRateRequest,
  GlAccountDto,
  ListGlAccountsQuery,
  ListTaxRatesQuery,
  Paginated,
  TaxRateDto,
  UpdateGlAccountRequest,
  UpdateTaxRateRequest,
} from '@silky/contracts';
import {
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
  TaxRateEntity,
  TenantEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { createReferenceCache } from '../../../common/ttl-cache.js';
import { assertValidCurrency } from './fx.util.js';
import { splitInclusiveTax as computeInclusiveTaxSplit } from './gl-math.util.js';
import {
  SYSTEM_ACCOUNTS,
  type TaxSplit,
  rethrowUtilError,
  round6,
} from './gl-shared.js';

@Injectable()
export class GlCoaService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
    @InjectRepository(TaxRateEntity)
    private readonly taxRates: Repository<TaxRateEntity>,
    @InjectRepository(GlJournalLineEntity)
    private readonly journalLines: Repository<GlJournalLineEntity>,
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
    const toUpdate: GlAccountEntity[] = [];
    for (const seed of SYSTEM_ACCOUNTS) {
      const found = byCode.get(seed.code);
      if (!found) {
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
        continue;
      }
      // Keep system seed names in sync (e.g. 3103 → 本年利润).
      if (found.isSystem && found.name !== seed.name) {
        found.name = seed.name;
        toUpdate.push(found);
      }
    }
    if (toCreate.length > 0) {
      await repo.save(toCreate);
    }
    if (toUpdate.length > 0) {
      await repo.save(toUpdate);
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

  async requireAccountById(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<GlAccountEntity> {
    await this.ensureDefaultAccounts(tenantId, manager);
    const repo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.accounts;
    const row = await repo.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new BadRequestException('finance.coa.notFound');
    }
    return row;
  }

  async listTaxRates(
    tenantId: string,
    query: ListTaxRatesQuery = {},
  ): Promise<Paginated<TaxRateDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    return this.referenceCache.getOrLoad(
      `tax-rates:${tenantId}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.taxRates.findAndCount({
          where: { tenantId },
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toTaxRateDto(row)),
          meta: {
            page,
            pageSize,
            total,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
        };
      },
    );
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

  async listAccounts(
    tenantId: string,
    query: ListGlAccountsQuery = {},
  ): Promise<Paginated<GlAccountDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    return this.referenceCache.getOrLoad(
      `gl-accounts:${tenantId}:p${page}:s${pageSize}`,
      async () => {
        await this.ensureDefaultAccounts(tenantId);
        const [rows, total] = await this.accounts.findAndCount({
          where: { tenantId },
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toAccountDto(row)),
          meta: {
            page,
            pageSize,
            total,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
        };
      },
    );
  }

  async createAccount(
    tenantId: string,
    input: CreateGlAccountRequest,
  ): Promise<GlAccountDto> {
    await this.ensureDefaultAccounts(tenantId);
    const code = this.requireCode(input.code);
    const name = this.requireName(input.name);
    const type = this.requireAccountType(input.type);
    const currency = await this.resolveAccountCurrency(
      tenantId,
      type,
      input.currency,
    );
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
        currency,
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
      input.isPostable === undefined &&
      input.currency === undefined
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
        await this.assertAccountHasNoPostedLines(tenantId, row.id);
      }
      row.type = nextType;
    }
    if (input.isPostable !== undefined) {
      row.isPostable = Boolean(input.isPostable);
    }
    if (input.currency !== undefined) {
      const nextCurrency = await this.resolveAccountCurrency(
        tenantId,
        row.type,
        input.currency,
      );
      if (nextCurrency !== (row.currency ?? null)) {
        await this.assertAccountHasNoPostedLines(tenantId, row.id);
      }
      row.currency = nextCurrency;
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

  async requireBaseCurrency(tenantId: string): Promise<string> {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({
      where: { id: tenantId },
    });
    if (!tenant) {
      throw new NotFoundException('org.tenantNotFound');
    }
    try {
      return assertValidCurrency(tenant.baseCurrency || 'CNY');
    } catch (err) {
      rethrowUtilError(err);
    }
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

  private async resolveAccountCurrency(
    tenantId: string,
    type: GlAccountType,
    raw: string | null | undefined,
  ): Promise<string | null> {
    if (raw == null || String(raw).trim() === '') {
      return null;
    }
    if (type !== GlAccountType.ASSET) {
      throw new BadRequestException('finance.coa.currencyOnlyAsset');
    }
    const base = await this.requireBaseCurrency(tenantId);
    let currency: string;
    try {
      currency = assertValidCurrency(raw);
    } catch (err) {
      rethrowUtilError(err);
    }
    if (currency === base) {
      return null;
    }
    return currency;
  }

  private async assertAccountHasNoPostedLines(
    tenantId: string,
    accountId: string,
  ): Promise<void> {
    const postedUsage = await this.journalLines
      .createQueryBuilder('line')
      .innerJoin(
        GlJournalEntity,
        'journal',
        'journal.id = line.journalId AND journal.tenantId = line.tenantId',
      )
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.accountId = :accountId', { accountId })
      .andWhere('journal.status = :status', {
        status: GlJournalStatus.POSTED,
      })
      .getOne();
    if (postedUsage) {
      throw new BadRequestException('finance.coa.cannotChangeWhenPosted');
    }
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
      currency: row.currency ?? null,
    };
  }
}
