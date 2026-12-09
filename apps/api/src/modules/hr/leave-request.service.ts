import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LeaveRequestStatus,
  LeaveType,
  MAX_PAGE_SIZE,
  PayrollRunStatus,
} from '@silky/common';
import type {
  CreateLeaveRequestRequest,
  LeaveRequestDto,
  ListLeaveRequestsQuery,
  PageMeta,
  UpdateLeaveRequestRequest,
} from '@silky/contracts';
import { LeaveRequestEntity, PayrollRunEntity } from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import {
  assertSameCalendarMonth,
  requireIsoDate,
  round4,
  yearMonthOf,
} from './hr-date.util.js';
import { HrEmployeeService } from './hr-employee.service.js';
import { LeaveBalanceService } from './leave-balance.service.js';

@Injectable()
export class LeaveRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly employees: HrEmployeeService,
    private readonly leaveBalances: LeaveBalanceService,
    @InjectRepository(LeaveRequestEntity)
    private readonly leaveRequests: Repository<LeaveRequestEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListLeaveRequestsQuery = {},
  ): Promise<{ items: LeaveRequestDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.leaveRequests
      .createQueryBuilder('lr')
      .where('lr.tenantId = :tenantId', { tenantId });
    if (query.employeeId) {
      qb.andWhere('lr.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    if (query.status) {
      if (!Object.values(LeaveRequestStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid leave status: ${query.status}`);
      }
      qb.andWhere('lr.status = :status', { status: query.status });
    }
    if (query.from) {
      qb.andWhere('lr.startDate >= :from', {
        from: requireIsoDate(query.from, 'from'),
      });
    }
    if (query.to) {
      qb.andWhere('lr.endDate <= :to', {
        to: requireIsoDate(query.to, 'to'),
      });
    }
    qb.orderBy('lr.startDate', 'DESC').addOrderBy('lr.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    return {
      items: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async get(tenantId: string, id: string): Promise<LeaveRequestDto> {
    const row = await this.leaveRequests.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Leave request not found');
    return this.toDto(row);
  }

  async create(
    tenantId: string,
    input: CreateLeaveRequestRequest,
  ): Promise<LeaveRequestDto> {
    await this.employees.requireActiveEmployee(tenantId, input.employeeId);
    const leaveType = this.parseLeaveType(input.leaveType);
    const startDate = requireIsoDate(input.startDate, 'startDate');
    const endDate = requireIsoDate(input.endDate, 'endDate');
    assertSameCalendarMonth(startDate, endDate);
    const days = this.requirePositiveDays(input.days);
    const saved = await this.leaveRequests.save(
      this.leaveRequests.create({
        tenantId,
        number: nextDocumentNumber('LV'),
        employeeId: input.employeeId,
        leaveType,
        startDate,
        endDate,
        days: String(days),
        reason: this.normalizeReason(input.reason),
        status: LeaveRequestStatus.DRAFT,
      }),
    );
    return this.toDto(saved);
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateLeaveRequestRequest,
  ): Promise<LeaveRequestDto> {
    if (
      input.leaveType === undefined &&
      input.startDate === undefined &&
      input.endDate === undefined &&
      input.days === undefined &&
      input.reason === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== LeaveRequestStatus.DRAFT) {
        throw new BadRequestException('Only DRAFT leave requests can be updated');
      }
      if (input.leaveType !== undefined) {
        row.leaveType = this.parseLeaveType(input.leaveType);
      }
      const startDate =
        input.startDate !== undefined
          ? requireIsoDate(input.startDate, 'startDate')
          : row.startDate;
      const endDate =
        input.endDate !== undefined
          ? requireIsoDate(input.endDate, 'endDate')
          : row.endDate;
      assertSameCalendarMonth(startDate, endDate);
      row.startDate = startDate;
      row.endDate = endDate;
      if (input.days !== undefined) {
        row.days = String(this.requirePositiveDays(input.days));
      }
      if (input.reason !== undefined) {
        row.reason = this.normalizeReason(input.reason);
      }
      return this.toDto(await repo.save(row));
    });
  }

  async delete(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== LeaveRequestStatus.DRAFT) {
        throw new BadRequestException('Only DRAFT leave requests can be deleted');
      }
      await repo.remove(row);
    });
  }

  async submit(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.transition(tenantId, id, LeaveRequestStatus.DRAFT, LeaveRequestStatus.SUBMITTED);
  }

  async approve(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== LeaveRequestStatus.SUBMITTED) {
        throw new BadRequestException(
          `Cannot move leave request from ${row.status} to ${LeaveRequestStatus.APPROVED}`,
        );
      }
      const { year } = yearMonthOf(row.startDate);
      await this.leaveBalances.consumeOnApprove(
        tenantId,
        row.employeeId,
        row.leaveType,
        year,
        Number(row.days),
        manager,
      );
      row.status = LeaveRequestStatus.APPROVED;
      return this.toDto(await repo.save(row));
    });
  }

  async reject(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.transition(
      tenantId,
      id,
      LeaveRequestStatus.SUBMITTED,
      LeaveRequestStatus.REJECTED,
    );
  }

  async cancel(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Leave request not found');
      if (
        row.status !== LeaveRequestStatus.DRAFT &&
        row.status !== LeaveRequestStatus.SUBMITTED &&
        row.status !== LeaveRequestStatus.APPROVED
      ) {
        throw new BadRequestException(
          `Cannot cancel leave request in status ${row.status}`,
        );
      }
      if (row.status === LeaveRequestStatus.APPROVED) {
        await this.assertMonthNotPosted(tenantId, row.startDate, manager);
        const { year } = yearMonthOf(row.startDate);
        await this.leaveBalances.releaseOnCancel(
          tenantId,
          row.employeeId,
          row.leaveType,
          year,
          Number(row.days),
          manager,
        );
      }
      row.status = LeaveRequestStatus.CANCELLED;
      return this.toDto(await repo.save(row));
    });
  }

  private async transition(
    tenantId: string,
    id: string,
    from: LeaveRequestStatus,
    to: LeaveRequestStatus,
  ): Promise<LeaveRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== from) {
        throw new BadRequestException(
          `Cannot move leave request from ${row.status} to ${to}`,
        );
      }
      row.status = to;
      return this.toDto(await repo.save(row));
    });
  }

  private async assertMonthNotPosted(
    tenantId: string,
    isoDate: string,
    manager: EntityManager,
  ): Promise<void> {
    const { year, month } = yearMonthOf(isoDate);
    const posted = await manager.getRepository(PayrollRunEntity).findOne({
      where: {
        tenantId,
        year,
        month,
        status: PayrollRunStatus.POSTED,
      },
    });
    if (posted) {
      throw new BadRequestException(
        `Cannot change approved leave in posted payroll month ${year}-${String(month).padStart(2, '0')}`,
      );
    }
  }

  private parseLeaveType(value: LeaveType | string): LeaveType {
    if (!Object.values(LeaveType).includes(value as LeaveType)) {
      throw new BadRequestException(`Invalid leave type: ${value}`);
    }
    return value as LeaveType;
  }

  private requirePositiveDays(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException('days must be a positive number');
    }
    return round4(n);
  }

  private normalizeReason(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 500) {
      throw new BadRequestException('reason must be at most 500 characters');
    }
    return trimmed;
  }

  private toDto(row: LeaveRequestEntity): LeaveRequestDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      employeeId: row.employeeId,
      leaveType: row.leaveType,
      startDate: row.startDate,
      endDate: row.endDate,
      days: Number(row.days),
      reason: row.reason ?? null,
      status: row.status,
    };
  }
}
