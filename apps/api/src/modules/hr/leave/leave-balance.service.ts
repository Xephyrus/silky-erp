import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LeaveAccrualMode,
  LeaveType,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  AccrueLeaveBalancesRequest,
  AccrueLeaveBalancesResult,
  CarryoverLeaveBalancesRequest,
  CarryoverLeaveBalancesResult,
  CreateLeavePolicyRequest,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  ListLeaveBalancesQuery,
  ListLeaveEntitlementsQuery,
  ListLeavePoliciesQuery,
  Paginated,
  UpdateLeavePolicyRequest,
  UpsertLeaveEntitlementRequest,
} from '@silky/contracts';
import {
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeavePolicyEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { HrEmployeeService } from '../employees/hr-employee.service.js';
import { round4 } from '../hr-date.util.js';
import {
  accruedGrantThrough,
  canConsume,
  carryoverDays,
  defaultAccrualThroughMonth,
  isBalanceLeaveType,
  parseAccrualMode,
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

  async listPolicies(
    tenantId: string,
    query: ListLeavePoliciesQuery = {},
  ): Promise<Paginated<LeavePolicyDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.policies.findAndCount({
      where: { tenantId },
      order: { leaveType: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toPolicyDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async createPolicy(
    tenantId: string,
    input: CreateLeavePolicyRequest,
  ): Promise<LeavePolicyDto> {
    const leaveType = this.requireBalanceLeaveType(input.leaveType);
    const annualDays = this.requirePositiveDays(input.annualDays, 'annualDays');
    const accrualMode = this.requireAccrualMode(input.accrualMode);
    const carryoverMaxDays = this.requireNonNegativeDays(
      input.carryoverMaxDays ?? 0,
      'carryoverMaxDays',
    );
    try {
      const saved = await this.policies.save(
        this.policies.create({
          tenantId,
          leaveType,
          annualDays: String(annualDays),
          accrualMode,
          carryoverMaxDays: String(carryoverMaxDays),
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
    if (input.annualDays !== undefined) {
      row.annualDays = String(
        this.requirePositiveDays(input.annualDays, 'annualDays'),
      );
    }
    if (input.accrualMode !== undefined) {
      row.accrualMode = this.requireAccrualMode(input.accrualMode);
    }
    if (input.carryoverMaxDays !== undefined) {
      row.carryoverMaxDays = String(
        this.requireNonNegativeDays(input.carryoverMaxDays, 'carryoverMaxDays'),
      );
    }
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
   * List balances (read-only). Ensure / MONTHLY catch-up lives on `accrue`.
   */
  async listBalances(
    tenantId: string,
    query: ListLeaveBalancesQuery = {},
  ): Promise<Paginated<LeaveBalanceDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const year =
      query.year != null
        ? this.requireYear(query.year)
        : new Date().getUTCFullYear();

    const qb = this.balances
      .createQueryBuilder('lb')
      .where('lb.tenantId = :tenantId', { tenantId })
      .andWhere('lb.year = :year', { year });
    if (query.employeeId) {
      qb.andWhere('lb.employeeId = :employeeId', {
        employeeId: requireTrimmed(query.employeeId, 'employeeId'),
      });
    }
    if (query.leaveType) {
      qb.andWhere('lb.leaveType = :leaveType', {
        leaveType: this.requireBalanceLeaveType(query.leaveType),
      });
    }
    qb.orderBy('lb.employeeId', 'ASC').addOrderBy('lb.leaveType', 'ASC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    return {
      items: rows.map((row) => this.toBalanceDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  /**
   * Catch up MONTHLY accrual through `month` (idempotent). FULL grants are ensured once.
   */
  async accrue(
    tenantId: string,
    input: AccrueLeaveBalancesRequest,
  ): Promise<AccrueLeaveBalancesResult> {
    const year = this.requireYear(input.year);
    const month =
      input.month != null
        ? this.requireMonth(input.month)
        : new Date().getUTCMonth() + 1;
    let employeeIds: string[];
    if (input.employeeId) {
      employeeIds = [requireTrimmed(input.employeeId, 'employeeId')];
    } else {
      employeeIds = [];
      let page = 1;
      for (;;) {
        const paged = await this.employees.listEmployees(tenantId, {
          page,
          pageSize: MAX_PAGE_SIZE,
        });
        employeeIds.push(...paged.items.map((row) => row.id));
        if (page >= paged.meta.totalPages) break;
        page += 1;
      }
    }

    let updated = 0;
    for (const employeeId of employeeIds) {
      if (input.employeeId) {
        await this.employees.getEmployee(tenantId, employeeId);
      }
      const types = await this.configuredTypes(tenantId, employeeId);
      for (const leaveType of types) {
        const changed = await this.dataSource.transaction(async (manager) => {
          const before = await this.findBalance(
            tenantId,
            employeeId,
            leaveType,
            year,
            manager,
          );
          const beforeGranted = before ? Number(before.grantedDays) : null;
          const beforeMonth = before?.accruedThroughMonth ?? null;
          await this.ensureYearBalance(
            tenantId,
            employeeId,
            leaveType,
            year,
            manager,
          );
          await this.catchUpAccrual(
            tenantId,
            employeeId,
            leaveType,
            year,
            month,
            manager,
          );
          const after = await this.findBalance(
            tenantId,
            employeeId,
            leaveType,
            year,
            manager,
          );
          if (!after) return false;
          return (
            beforeGranted !== Number(after.grantedDays) ||
            beforeMonth !== after.accruedThroughMonth
          );
        });
        if (changed) updated += 1;
      }
    }
    return { year, month, updated };
  }

  /**
   * Carry remaining days into fromYear+1 up to each policy's carryoverMaxDays (idempotent).
   */
  async carryover(
    tenantId: string,
    input: CarryoverLeaveBalancesRequest,
  ): Promise<CarryoverLeaveBalancesResult> {
    const fromYear = this.requireYear(input.fromYear);
    const toYear = fromYear + 1;
    if (toYear > 2100) {
      throw new BadRequestException('hr.balance.yearRange');
    }
    const employeeFilter = input.employeeId
      ? requireTrimmed(input.employeeId, 'employeeId')
      : undefined;
    if (employeeFilter) {
      await this.employees.getEmployee(tenantId, employeeFilter);
    }

    const where: {
      tenantId: string;
      year: number;
      employeeId?: string;
    } = { tenantId, year: fromYear };
    if (employeeFilter) where.employeeId = employeeFilter;
    const fromRows = await this.balances.find({ where });

    let updated = 0;
    for (const from of fromRows) {
      if (!isBalanceLeaveType(from.leaveType)) continue;
      const changed = await this.dataSource.transaction(async (manager) => {
        const locked = await findOneForUpdate(
          manager,
          manager.getRepository(LeaveBalanceEntity),
          {
            tenantId,
            employeeId: from.employeeId,
            leaveType: from.leaveType,
            year: fromYear,
          },
        );
        if (!locked) return false;

        // Make sure MONTHLY accrual is current before measuring the remaining
        // days; otherwise a rerun can carry over an under-accrued balance and
        // later force the next year negative.
        await this.catchUpAccrual(
          tenantId,
          locked.employeeId,
          locked.leaveType,
          fromYear,
          12,
          manager,
        );
        const fresh = await findOneForUpdate(
          manager,
          manager.getRepository(LeaveBalanceEntity),
          {
            tenantId,
            employeeId: locked.employeeId,
            leaveType: locked.leaveType,
            year: fromYear,
          },
        );
        if (!fresh) return false;

        const policy = await manager.getRepository(LeavePolicyEntity).findOne({
          where: { tenantId, leaveType: from.leaveType },
        });
        const maxCarry = policy ? Number(policy.carryoverMaxDays) : 0;
        const remaining = remainingDays(
          Number(fresh.grantedDays),
          Number(fresh.usedDays),
        );
        const carry = carryoverDays(remaining, maxCarry);

        const next = await this.ensureYearBalance(
          tenantId,
          from.employeeId,
          from.leaveType,
          toYear,
          manager,
        );
        if (!next) return false;

        const oldCarried = Number(next.carriedInDays);
        const delta = round4(carry - oldCarried);
        if (Math.abs(delta) < 1e-9) return false;

        next.carriedInDays = String(carry);
        next.grantedDays = String(round4(Number(next.grantedDays) + delta));
        await manager.getRepository(LeaveBalanceEntity).save(next);
        return true;
      });
      if (changed) updated += 1;
    }
    return { fromYear, toYear, updated };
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

    const throughMonth = defaultAccrualThroughMonth(year);
    await this.catchUpAccrual(
      tenantId,
      employeeId,
      leaveType,
      year,
      throughMonth,
      manager,
      annual,
    );
    const fresh = await findOneForUpdate(
      manager,
      manager.getRepository(LeaveBalanceEntity),
      { tenantId, employeeId, leaveType, year },
    );
    if (!fresh) return;

    const granted = Number(fresh.grantedDays);
    const used = Number(fresh.usedDays);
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
    fresh.usedDays = String(round4(used + requestDays));
    await manager.getRepository(LeaveBalanceEntity).save(fresh);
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

  private async resolvePolicyMode(
    tenantId: string,
    leaveType: LeaveType,
    manager: EntityManager,
  ): Promise<{ mode: LeaveAccrualMode; carryoverMaxDays: number }> {
    const policy = await manager.getRepository(LeavePolicyEntity).findOne({
      where: { tenantId, leaveType },
    });
    return {
      mode: parseAccrualMode(policy?.accrualMode),
      carryoverMaxDays: policy ? Number(policy.carryoverMaxDays) : 0,
    };
  }

  private async findBalance(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    year: number,
    manager: EntityManager,
  ): Promise<LeaveBalanceEntity | null> {
    return manager.getRepository(LeaveBalanceEntity).findOne({
      where: { tenantId, employeeId, leaveType, year },
    });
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

    const { mode } = await this.resolvePolicyMode(tenantId, leaveType, manager);
    const balances = manager.getRepository(LeaveBalanceEntity);
    let row = await findOneForUpdate(manager, balances, {
      tenantId,
      employeeId,
      leaveType,
      year,
    });
    if (row) return row;

    const grantedDays =
      mode === LeaveAccrualMode.MONTHLY ? '0' : String(annual);
    const accruedThroughMonth = mode === LeaveAccrualMode.MONTHLY ? 0 : 12;

    try {
      row = await balances.save(
        balances.create({
          tenantId,
          employeeId,
          leaveType,
          year,
          grantedDays,
          usedDays: '0',
          carriedInDays: '0',
          accruedThroughMonth,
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

  /**
   * Advance MONTHLY accrual through `throughMonth`; FULL ensures full grant once.
   */
  private async catchUpAccrual(
    tenantId: string,
    employeeId: string,
    leaveType: LeaveType,
    year: number,
    throughMonth: number,
    manager: EntityManager,
    annualOverride?: number | null,
  ): Promise<void> {
    const annual =
      annualOverride !== undefined
        ? annualOverride
        : await this.resolveAnnualGrant(tenantId, employeeId, leaveType, manager);
    if (annual == null) return;

    const { mode } = await this.resolvePolicyMode(tenantId, leaveType, manager);
    const balances = manager.getRepository(LeaveBalanceEntity);
    const row = await findOneForUpdate(manager, balances, {
      tenantId,
      employeeId,
      leaveType,
      year,
    });
    if (!row) return;

    if (mode === LeaveAccrualMode.FULL) {
      const targetGranted = round4(annual + Number(row.carriedInDays));
      let dirty = false;
      if (Math.abs(Number(row.grantedDays) - targetGranted) > 1e-9) {
        // Only bump up when under-granted (do not clobber manual/carry adjustments downward incorrectly).
        // FULL: granted should be annual + carriedIn.
        row.grantedDays = String(targetGranted);
        dirty = true;
      }
      if (row.accruedThroughMonth !== 12) {
        row.accruedThroughMonth = 12;
        dirty = true;
      }
      if (dirty) await balances.save(row);
      return;
    }

    const targetMonth = Math.max(0, Math.min(12, Math.floor(throughMonth)));
    if (row.accruedThroughMonth >= targetMonth) return;

    const prevAccrued = accruedGrantThrough(annual, row.accruedThroughMonth);
    const nextAccrued = accruedGrantThrough(annual, targetMonth);
    const delta = round4(nextAccrued - prevAccrued);
    row.grantedDays = String(round4(Number(row.grantedDays) + delta));
    row.accruedThroughMonth = targetMonth;
    await balances.save(row);
  }

  private requireBalanceLeaveType(value: LeaveType | string): LeaveType {
    if (!Object.values(LeaveType).includes(value as LeaveType)) {
      throw new BadRequestException({
        message: 'hr.balance.invalidType',
        args: { leaveType: value },
      });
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

  private requireAccrualMode(
    value: LeaveAccrualMode | string | undefined,
  ): LeaveAccrualMode {
    if (value == null || value === '') return LeaveAccrualMode.FULL;
    if (
      value === LeaveAccrualMode.FULL ||
      value === LeaveAccrualMode.MONTHLY
    ) {
      return value;
    }
    throw new BadRequestException({
      message: 'hr.balance.invalidAccrualMode',
      args: { accrualMode: value },
    });
  }

  private requirePositiveDays(value: unknown, field: string): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException({
        message: 'hr.balance.positiveNumber',
        args: { field },
      });
    }
    return round4(n);
  }

  private requireNonNegativeDays(value: unknown, field: string): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      throw new BadRequestException({
        message: 'hr.balance.nonNegativeNumber',
        args: { field },
      });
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

  private requireMonth(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 12) {
      throw new BadRequestException('hr.balance.monthRange');
    }
    return n;
  }

  private toPolicyDto(row: LeavePolicyEntity): LeavePolicyDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      leaveType: row.leaveType,
      annualDays: Number(row.annualDays),
      accrualMode: parseAccrualMode(row.accrualMode),
      carryoverMaxDays: Number(row.carryoverMaxDays ?? 0),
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
      carriedInDays: Number(row.carriedInDays ?? 0),
      accruedThroughMonth: Number(row.accruedThroughMonth ?? 0),
    };
  }
}

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'hr.balance.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'hr.balance.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}
