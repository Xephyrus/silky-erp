import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { GlAccountType } from '@silky/common';
import type {
  PayrollGlMappingDto,
  UpdatePayrollGlMappingRequest,
} from '@silky/contracts';
import {
  GlAccountEntity,
  PayrollGlMappingEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { GlService } from '../../finance/gl/gl.service.js';

const DEFAULT_EXPENSE_CODE = '6602';
const DEFAULT_WAGES_CODE = '2211';
const DEFAULT_SOCIAL_CODE = '2241';

@Injectable()
export class PayrollGlMappingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    @InjectRepository(PayrollGlMappingEntity)
    private readonly mappings: Repository<PayrollGlMappingEntity>,
  ) {}

  async getMapping(tenantId: string): Promise<PayrollGlMappingDto> {
    const row = await this.ensureMapping(tenantId);
    return this.toDto(tenantId, row);
  }

  async updateMapping(
    tenantId: string,
    input: UpdatePayrollGlMappingRequest,
  ): Promise<PayrollGlMappingDto> {
    return this.dataSource.transaction(async (manager) => {
      const row = await this.ensureMapping(tenantId, manager);
      const expense = await this.requireMappedAccount(
        tenantId,
        input.expenseAccountId,
        GlAccountType.EXPENSE,
        'expenseAccountId',
        manager,
      );
      const wages = await this.requireMappedAccount(
        tenantId,
        input.wagesPayableAccountId,
        GlAccountType.LIABILITY,
        'wagesPayableAccountId',
        manager,
      );
      const social = await this.requireMappedAccount(
        tenantId,
        input.socialPayableAccountId,
        GlAccountType.LIABILITY,
        'socialPayableAccountId',
        manager,
      );
      row.expenseAccountId = expense.id;
      row.wagesPayableAccountId = wages.id;
      row.socialPayableAccountId = social.id;
      const saved = await manager
        .getRepository(PayrollGlMappingEntity)
        .save(row);
      return this.toDto(tenantId, saved, manager);
    });
  }

  /**
   * Resolve mapping inside an open transaction (payroll post/payout).
   */
  async requireMapping(
    tenantId: string,
    manager: EntityManager,
  ): Promise<PayrollGlMappingEntity> {
    return this.ensureMapping(tenantId, manager);
  }

  private async ensureMapping(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<PayrollGlMappingEntity> {
    await this.glService.ensureDefaultAccounts(tenantId, manager);
    const repo = manager
      ? manager.getRepository(PayrollGlMappingEntity)
      : this.mappings;
    const existing = await repo.findOne({ where: { tenantId } });
    if (existing) return existing;

    const expense = await this.glService.requireAccountByCode(
      tenantId,
      DEFAULT_EXPENSE_CODE,
      manager,
    );
    const wages = await this.glService.requireAccountByCode(
      tenantId,
      DEFAULT_WAGES_CODE,
      manager,
    );
    const social = await this.glService.requireAccountByCode(
      tenantId,
      DEFAULT_SOCIAL_CODE,
      manager,
    );
    try {
      return await repo.save(
        repo.create({
          tenantId,
          expenseAccountId: expense.id,
          wagesPayableAccountId: wages.id,
          socialPayableAccountId: social.id,
        }),
      );
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const again = await repo.findOne({ where: { tenantId } });
      if (!again) throw err;
      return again;
    }
  }

  private async requireMappedAccount(
    tenantId: string,
    accountId: unknown,
    expectedType: GlAccountType,
    field: string,
    manager: EntityManager,
  ): Promise<GlAccountEntity> {
    if (typeof accountId !== 'string' || !accountId.trim()) {
      throw new BadRequestException({
        message: 'hr.payroll.mapping.fieldRequired',
        args: { field },
      });
    }
    const account = await this.glService.requireAccountById(
      tenantId,
      accountId.trim(),
      manager,
    );
    if (account.type !== expectedType) {
      throw new BadRequestException({
        message: 'hr.payroll.mapping.wrongType',
        args: { field, expected: expectedType, actual: account.type },
      });
    }
    if (!account.isPostable) {
      throw new BadRequestException({
        message: 'hr.payroll.mapping.notPostable',
        args: { field, code: account.code },
      });
    }
    return account;
  }

  private async toDto(
    tenantId: string,
    row: PayrollGlMappingEntity,
    manager?: EntityManager,
  ): Promise<PayrollGlMappingDto> {
    const repo = manager
      ? manager.getRepository(GlAccountEntity)
      : this.dataSource.getRepository(GlAccountEntity);
    const ids = [
      row.expenseAccountId,
      row.wagesPayableAccountId,
      row.socialPayableAccountId,
    ];
    const accounts = await repo
      .createQueryBuilder('a')
      .where('a.tenantId = :tenantId', { tenantId })
      .andWhere('a.id IN (:...ids)', { ids })
      .getMany();
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const expense = byId.get(row.expenseAccountId);
    const wages = byId.get(row.wagesPayableAccountId);
    const social = byId.get(row.socialPayableAccountId);
    if (!expense || !wages || !social) {
      throw new NotFoundException('hr.payroll.mapping.accountMissing');
    }
    return {
      id: row.id,
      tenantId: row.tenantId,
      expenseAccountId: row.expenseAccountId,
      wagesPayableAccountId: row.wagesPayableAccountId,
      socialPayableAccountId: row.socialPayableAccountId,
      expenseAccountCode: expense.code,
      wagesPayableAccountCode: wages.code,
      socialPayableAccountCode: social.code,
    };
  }
}
