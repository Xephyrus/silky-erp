import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  GlAccountType,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  BankAccountDto,
  CreateBankAccountRequest,
  ListBankAccountsQuery,
  Paginated,
  UpdateBankAccountRequest,
} from '@silky/contracts';
import {
  BankAccountEntity,
  BankStatementEntity,
  GlAccountEntity,
} from '@silky/database';
import { assertValidCurrency } from '../gl/fx.util.js';
import { requireTrimmed } from './bank-recon.util.js';

@Injectable()
export class BankAccountService {
  constructor(
    @InjectRepository(BankAccountEntity)
    private readonly bankAccounts: Repository<BankAccountEntity>,
    @InjectRepository(BankStatementEntity)
    private readonly statements: Repository<BankStatementEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accounts: Repository<GlAccountEntity>,
  ) {}
  async listBankAccounts(
    tenantId: string,
    query: ListBankAccountsQuery = {},
  ): Promise<Paginated<BankAccountDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.bankAccounts.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toBankAccountDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async createBankAccount(
    tenantId: string,
    input: CreateBankAccountRequest,
  ): Promise<BankAccountDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    const glAccountId = requireTrimmed(input.glAccountId, 'glAccountId');
    const glAccount = await this.assertBankGlAccount(tenantId, glAccountId);
    await this.assertUniqueBankCode(tenantId, code);
    const currency = this.resolveBankCurrency(
      input.currency,
      glAccount.currency,
    );

    const saved = await this.bankAccounts.save(
      this.bankAccounts.create({
        tenantId,
        code,
        name,
        glAccountId,
        currency,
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
      input.currency === undefined &&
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
    let glCurrency: string | null = null;
    if (input.glAccountId !== undefined) {
      const glAccountId = requireTrimmed(input.glAccountId, 'glAccountId');
      const glAccount = await this.assertBankGlAccount(tenantId, glAccountId);
      row.glAccountId = glAccountId;
      glCurrency = glAccount.currency;
    }
    if (input.currency !== undefined || input.glAccountId !== undefined) {
      if (input.currency !== undefined) {
        row.currency = this.resolveBankCurrency(input.currency, glCurrency);
      } else if (glCurrency) {
        row.currency = assertValidCurrency(glCurrency);
      }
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


  async requireBankAccount(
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
  ): Promise<GlAccountEntity> {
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
    return account;
  }

  private resolveBankCurrency(
    raw: string | null | undefined,
    glCurrency: string | null | undefined,
  ): string {
    try {
      if (raw != null && String(raw).trim() !== '') {
        return assertValidCurrency(raw);
      }
      if (glCurrency != null && String(glCurrency).trim() !== '') {
        return assertValidCurrency(glCurrency);
      }
      return 'CNY';
    } catch (err) {
      if (err instanceof Error) {
        throw new BadRequestException(err.message);
      }
      throw new BadRequestException(String(err));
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

  private toBankAccountDto(row: BankAccountEntity): BankAccountDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      glAccountId: row.glAccountId,
      currency: row.currency || 'CNY',
      isActive: row.isActive,
    };
  }
}
