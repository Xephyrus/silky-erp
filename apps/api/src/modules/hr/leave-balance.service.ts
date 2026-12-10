import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { LeaveType } from '@silky/common';
import type {
  CreateLeavePolicyRequest,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  ListLeaveBalancesQuery,
  ListLeaveEntitlementsQuery,
  UpdateLeavePolicyRequest,
  UpsertLeaveEntitlementRequest,
} from '@silky/contracts';
import {
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeavePolicyEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../common/db-error.util.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { HrEmployeeService } from './hr-employee.service.js';
import { round4 } from './hr-date.util.js';
import {
  canConsume,
  isBalanceLeaveType,
  remainingDays,
  resolveAnnualDays,
} from './leave-balance.util.js';

@Injectable()
export class LeaveBalanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly employees: HrEmployeeService,
    @InjectRepository(LeavePolicyEntity)
    private readonly policies: Repository<LeavePolicyEntity>,
    @InjectRepository(LeaveEntitlementEntity)
    private readonly entitlements: Repository<LeaveEntitlementEntity>,
    @InjectRepository(LeaveBalanceEntity)
    private readonly balances: Repository<LeaveBalanceEntity>,
  ) {}

  async listPolicies(tenantId: string): Promise<LeavePolicyDto[]> {
    const rows = await this.policies.find({
      where: { tenantId },
      order: { leaveType: 'ASC' },
    });
    return rows.map((row) => this.toPolicyDto(row));
  }

  async createPolicy(
    tenantId: string,
    input: CreateLeavePolicyRequest,
  ): Promise<LeavePolicyDto> {
    const leaveType = this.requireBalanceLeaveType(input.leaveType);
    const annualDays = this.requirePositiveDays(input.annualDays, 'annualDays');
    try {
      const saved = await this.policies.save(
        this.policies.create({
          tenantId,
          leaveType,
          annualDays: String(annualDays),
        }),
      );
      return this.toPolicyDto(saved);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException({
          message: 'hr.balance.policyExists',
          args: { leaveType },
        });
      }
      throw err;
    }
  }

  async updatePolicy(
    tenantId: string,
    id: string,
    input: UpdateLeavePolicyRequest,
  ): Promise<LeavePolicyDto> {
    const row = await this.policies.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.balance.policyNotFound');
    row.annualDays = String(
      this.requirePositiveDays(input.annualDays, 'annualDays'),
    );
    return this.toPolicyDto(await this.policies.save(row));
  }

  async deletePolicy(tenantId: string, id: string): Promise<void> {
    const row = await this.policies.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.balance.policyNotFound');
    await this.policies.remove(row);
  }

  async listEntitlements(
    tenantId: string,
    query: ListLeaveEntitlementsQuery = {},
  ): Promise<LeaveEntitlementDto[]> {
    const where: {
      tenantId: string;
      employeeId?: string;
      leaveType?: LeaveType;
    } = { tenantId };
    if (query.employeeId) where.employeeId = query.employeeId;
    if (query.leaveType) {
      where.leaveType = this.requireBalanceLeaveType(query.leaveType);
    }
    const rows = await this.entitlements.find({
      where,
      order: { employeeId: 'ASC', leaveType: 'ASC' },
    });
    return rows.map((row) => this.toEntitlementDto(row));
  }

  async upsertEntitlement(
    tenantId: string,
    input: UpsertLeaveEntitlementRequest,
  ): Promise<LeaveEntitlementDto> {
    const employeeId = requireTrimmed(input.employeeId, 'employeeId');
    await this.employees.requireActiveEmployee(tenantId, employeeId);
    const leaveType = this.requireBalanceLeaveType(input.leaveType);
    const annualDays = this.requirePositiveDays(input.annualDays, 'annualDays');

    const existing = await this.entitlements.findOne({
      where: { tenantId, employeeId, leaveType },
    });
    if (existing) {
      existing.annualDays = String(annualDays);
      return this.toEntitlementDto(await this.entitlements.save(existing));
    }
    const saved = await this.entitlements.save(
      this.entitlements.create({
        tenantId,
        employeeId,
        leaveType,
        annualDays: String(annualDays),
      }),
    );
    return this.toEntitlementDto(saved);
  }

  async deleteEntitlement(tenantId: string, id: string): Promise<void> {
    const row = await this.entitlements.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.balance.entitlementNotFound');
    await this.entitlements.remove(row);
  }

  /**
   * List balances; when employeeId+year given, ensure rows for configured types.
   */
  async listBalances(
    tenantId: string,
    query: ListLeaveBalancesQuery = {},
  ): Promise<LeaveBalanceDto[]> {
    const year =
      query.year != null
        ? this.requireYear(query.year)
        : new Date().getUTCFullYear();

    if (query.employeeId) {
      const employeeId = requireTrimmed(query.employeeId, 'employeeId');
      await this.employees.getEmployee(tenantId, employeeId);
      const types = query.leaveType
        ? [this.requireBalanceLeaveType(query.leaveType)]
        : [...(await this.configuredTypes(tenantId, employeeId))];
      for (const leaveType of types) {
        await this.dataSource.transaction(async (manager) => {
          await this.ensureYearBalance(
            tenantId,
            employeeId,
            leaveType,
            year,
            manager,
          );
        });
      }
    }

    const qb = this.balances
      .createQueryBuilder('lb')
      .where('lb.tenantId = :tenantId', { tenantId })
      .andWhere('lb.year = :year', { year });
    if (query.employeeId) {
      qb.andWhere('lb.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    if (query.leaveType) {
      qb.andWhere('lb.leaveType = :leaveType', {
        leaveType: this.requireBalanceLeaveType(query.leaveType),
      });
    }
    qb.orderBy('lb.employeeId', 'ASC').addOrderBy('lb.leaveType', 'ASC');
    const rows = await qb.getMany();
    return rows.map((row) => this.toBalanceDto(row));
  }

  /**
   * Consume days on approve when entitlement is configured; no-op otherwise.
   */
  async consumeOnApprove(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    year: number,
    days: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!isBalanceLeaveType(leaveType)) return;
    const annual = await this.resolveAnnualGrant(
      tenantId,
      employeeId,
      leaveType,
      manager,
    );
    if (annual == null) return;

    const balance = await this.ensureYearBalance(
      tenantId,
      employeeId,
      leaveType,
      year,
      manager,
      annual,
    );
    if (!balance) return;

    const granted = Number(balance.grantedDays);
    const used = Number(balance.usedDays);
    const requestDays = round4(days);
    if (!canConsume(granted, used, requestDays)) {
      throw new BadRequestException({
        message: 'hr.balance.insufficient',
        args: {
          leaveType,
          year,
          remaining: remainingDays(granted, used),
          requested: requestDays,
        },
      });
    }
    balance.usedDays = String(round4(used + requestDays));
    await manager.getRepository(LeaveBalanceEntity).save(balance);
  }

  /**
   * Release days when cancelling an APPROVED request; no-op if no balance row.
   */
  async releaseOnCancel(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    year: number,
    days: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!isBalanceLeaveType(leaveType)) return;
    const balances = manager.getRepository(LeaveBalanceEntity);
    const balance = await findOneForUpdate(manager, balances, {
      tenantId,
      employeeId,
      leaveType,
      year,
    });
    if (!balance) return;
    const next = round4(Math.max(0, Number(balance.usedDays) - round4(days)));
    balance.usedDays = String(next);
    await balances.save(balance);
  }

  private async configuredTypes(
    tenantId: string,
    employeeId: string,
  ): Promise<LeaveType[]> {
    const [policies, overrides] = await Promise.all([
      this.policies.find({ where: { tenantId } }),
      this.entitlements.find({ where: { tenantId, employeeId } }),
    ]);
    const set = new Set<LeaveType>();
    for (const row of policies) {
      if (isBalanceLeaveType(row.leaveType)) set.add(row.leaveType);
    }
    for (const row of overrides) {
      if (isBalanceLeaveType(row.leaveType)) set.add(row.leaveType);
    }
    return [...set];
  }

  private async resolveAnnualGrant(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    manager: EntityManager,
  ): Promise<number | null> {
    const override = await manager.getRepository(LeaveEntitlementEntity).findOne({
      where: { tenantId, employeeId, leaveType },
    });
    const policy = await manager.getRepository(LeavePolicyEntity).findOne({
      where: { tenantId, leaveType },
    });
    return resolveAnnualDays(
      policy ? Number(policy.annualDays) : null,
      override ? Number(override.annualDays) : null,
    );
  }

  private async ensureYearBalance(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    year: number,
    manager: EntityManager,
    annualOverride?: number | null,
  ): Promise<LeaveBalanceEntity | null> {
    const annual =
      annualOverride !== undefined
        ? annualOverride
        : await this.resolveAnnualGrant(tenantId, employeeId, leaveType, manager);
    if (annual == null) return null;

    const balances = manager.getRepository(LeaveBalanceEntity);
    let row = await findOneForUpdate(manager, balances, {
      tenantId,
      employeeId,
      leaveType,
      year,
    });
    if (row) return row;

    try {
      row = await balances.save(
        balances.create({
          tenantId,
          employeeId,
          leaveType,
          year,
          grantedDays: String(annual),
          usedDays: '0',
        }),
      );
      return row;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      row = await findOneForUpdate(manager, balances, {
        tenantId,
        employeeId,
        leaveType,
        year,
      });
      return row;
    }
  }

  private requireBalanceLeaveType(value: LeaveType | string): LeaveType {
    if (!Object.values(LeaveType).includes(value as LeaveType)) {
      throw new BadRequestException({ message: 'hr.balance.invalidType', args: { leaveType: value } });
    }
    const leaveType = value as LeaveType;
    if (!isBalanceLeaveType(leaveType)) {
      throw new BadRequestException({
        message: 'hr.balance.typeNoEntitlement',
        args: { leaveType },
      });
    }
    return leaveType;
  }

  private requirePositiveDays(value: unknown, field: string): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException({ message: 'hr.balance.positiveNumber', args: { field } });
    }
    return round4(n);
  }

  private requireYear(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) {
      throw new BadRequestException('hr.balance.yearRange');
    }
    return n;
  }

  private toPolicyDto(row: LeavePolicyEntity): LeavePolicyDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      leaveType: row.leaveType,
      annualDays: Number(row.annualDays),
    };
  }

  private toEntitlementDto(row: LeaveEntitlementEntity): LeaveEntitlementDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      employeeId: row.employeeId,
      leaveType: row.leaveType,
      annualDays: Number(row.annualDays),
    };
  }

  private toBalanceDto(row: LeaveBalanceEntity): LeaveBalanceDto {
    const grantedDays = Number(row.grantedDays);
    const usedDays = Number(row.usedDays);
    return {
      id: row.id,
      tenantId: row.tenantId,
      employeeId: row.employeeId,
      leaveType: row.leaveType,
      year: row.year,
      grantedDays,
      usedDays,
      remainingDays: remainingDays(grantedDays, usedDays),
    };
  }
}

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({ message: 'hr.balance.fieldRequired', args: { field } });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({ message: 'hr.balance.fieldRequired', args: { field } });
  }
  return trimmed;
}
