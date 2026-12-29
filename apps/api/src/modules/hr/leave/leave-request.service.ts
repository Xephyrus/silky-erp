import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  DEFAULT_PAGE_SIZE,
  LeaveDaySession,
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
import { ApprovalRequestEntity, LeaveRequestEntity, PayrollRunEntity } from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import {
  assertSameCalendarMonth,
  inclusiveDayCount,
  requireIsoDate,
  round4,
  yearMonthOf,
} from '../hr-date.util.js';
import { HrEmployeeService } from '../employees/hr-employee.service.js';
import { LeaveBalanceService } from './leave-balance.service.js';

@Injectable()
export class LeaveRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly employees: HrEmployeeService,
    private readonly leaveBalances: LeaveBalanceService,
    private readonly approvalWriter: ApprovalWriterService,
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
        throw new BadRequestException({
          message: 'hr.leave.invalidStatus',
          args: { status: query.status },
        });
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
    if (!row) throw new NotFoundException('hr.leave.notFound');
    return this.toDto(row);
  }

  async create(tenantId: string, input: CreateLeaveRequestRequest): Promise<LeaveRequestDto> {
    await this.employees.requireActiveEmployee(tenantId, input.employeeId);
    const leaveType = this.parseLeaveType(input.leaveType);
    const startDate = requireIsoDate(input.startDate, 'startDate');
    const endDate = requireIsoDate(input.endDate, 'endDate');
    assertSameCalendarMonth(startDate, endDate);
    const days = this.requirePositiveDays(input.days);
    this.assertDaysWithinRange(startDate, endDate, days);
    const daySession = this.parseDaySession(input.daySession);
    this.assertDaySessionRules(daySession, startDate, endDate, days);
    const saved = await this.leaveRequests.save(
      this.leaveRequests.create({
        tenantId,
        number: nextDocumentNumber('LV'),
        employeeId: input.employeeId,
        leaveType,
        startDate,
        endDate,
        days: String(days),
        daySession,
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
      input.daySession === undefined &&
      input.reason === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('hr.leave.notFound');
      if (row.status !== LeaveRequestStatus.DRAFT) {
        throw new BadRequestException('hr.leave.onlyDraftUpdate');
      }
      if (input.leaveType !== undefined) {
        row.leaveType = this.parseLeaveType(input.leaveType);
      }
      const startDate =
        input.startDate !== undefined
          ? requireIsoDate(input.startDate, 'startDate')
          : row.startDate;
      const endDate =
        input.endDate !== undefined ? requireIsoDate(input.endDate, 'endDate') : row.endDate;
      assertSameCalendarMonth(startDate, endDate);
      row.startDate = startDate;
      row.endDate = endDate;
      const days =
        input.days !== undefined ? this.requirePositiveDays(input.days) : Number(row.days);
      this.assertDaysWithinRange(startDate, endDate, days);
      row.days = String(days);
      const daySession =
        input.daySession !== undefined
          ? this.parseDaySession(input.daySession)
          : (row.daySession ?? LeaveDaySession.FULL);
      this.assertDaySessionRules(daySession, startDate, endDate, days);
      row.daySession = daySession;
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
      if (!row) throw new NotFoundException('hr.leave.notFound');
      if (row.status !== LeaveRequestStatus.DRAFT) {
        throw new BadRequestException('hr.leave.onlyDraftDelete');
      }
      await repo.remove(row);
    });
  }

  async submit(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('hr.leave.notFound');
      if (row.status !== LeaveRequestStatus.DRAFT) {
        throw new BadRequestException({
          message: 'hr.leave.cannotSubmit',
          args: { from: row.status, to: LeaveRequestStatus.SUBMITTED },
        });
      }
      row.status = LeaveRequestStatus.SUBMITTED;
      await repo.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.LEAVE_REQUEST,
          documentId: row.id,
          documentAmount: null,
        },
        manager,
      );
      return this.toDto(row);
    });
  }

  /** Thin wrapper → shared ApprovalRequest decide path. */
  async approve(tenantId: string, id: string): Promise<LeaveRequestDto> {
    const pending = await this.requirePendingApproval(tenantId, id);
    const approvalService = await this.approvalService();
    await approvalService.approve(tenantId, pending.id, {});
    return this.get(tenantId, id);
  }

  /** Thin wrapper → shared ApprovalRequest decide path (reverts to DRAFT). */
  async reject(tenantId: string, id: string): Promise<LeaveRequestDto> {
    const pending = await this.requirePendingApproval(tenantId, id);
    const approvalService = await this.approvalService();
    await approvalService.reject(tenantId, pending.id, {});
    return this.get(tenantId, id);
  }

  async applyApprovedLeaveRequest(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const repo = manager.getRepository(LeaveRequestEntity);
    const row = await findOneForUpdate(manager, repo, { id, tenantId });
    if (!row) throw new NotFoundException('hr.leave.notFound');
    if (row.status !== LeaveRequestStatus.SUBMITTED) {
      throw new BadRequestException({
        message: 'hr.leave.cannotApprove',
        args: { status: row.status },
      });
    }
    await this.assertMonthNotPosted(tenantId, row.startDate, manager);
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
    await repo.save(row);
  }

  async revertLeaveRequestApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const repo = manager.getRepository(LeaveRequestEntity);
    const row = await findOneForUpdate(manager, repo, { id, tenantId });
    if (!row) throw new NotFoundException('hr.leave.notFound');
    if (row.status !== LeaveRequestStatus.SUBMITTED) {
      throw new BadRequestException({
        message: 'hr.leave.cannotRevert',
        args: { status: row.status },
      });
    }
    row.status = LeaveRequestStatus.DRAFT;
    await repo.save(row);
  }

  async cancel(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LeaveRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('hr.leave.notFound');
      if (
        row.status !== LeaveRequestStatus.DRAFT &&
        row.status !== LeaveRequestStatus.SUBMITTED &&
        row.status !== LeaveRequestStatus.APPROVED
      ) {
        throw new BadRequestException({
          message: 'hr.leave.cannotCancel',
          args: { status: row.status },
        });
      }
      if (row.status === LeaveRequestStatus.SUBMITTED) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.LEAVE_REQUEST,
          row.id,
          manager,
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

  /** Lazy resolve avoids ESM cycle with ApprovalService → HrService. */
  private async approvalService() {
    const { ApprovalService } = await import('../../approval/approval.service.js');
    return this.moduleRef.get(ApprovalService, { strict: false });
  }

  private async requirePendingApproval(
    tenantId: string,
    documentId: string,
  ): Promise<ApprovalRequestEntity> {
    const pending = await this.dataSource.getRepository(ApprovalRequestEntity).findOne({
      where: {
        tenantId,
        documentType: ApprovalDocumentType.LEAVE_REQUEST,
        documentId,
        status: ApprovalRequestStatus.PENDING,
      },
    });
    if (!pending) {
      throw new BadRequestException('hr.leave.noPendingApproval');
    }
    return pending;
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
        status: In([
          PayrollRunStatus.POSTED,
          PayrollRunStatus.PARTIALLY_PAID,
          PayrollRunStatus.PAID,
        ]),
      },
    });
    if (posted) {
      throw new BadRequestException({
        message: 'hr.leave.postedMonthLock',
        args: { year, month: String(month).padStart(2, '0') },
      });
    }
  }

  private parseLeaveType(value: LeaveType | string): LeaveType {
    if (!Object.values(LeaveType).includes(value as LeaveType)) {
      throw new BadRequestException({
        message: 'hr.leave.invalidType',
        args: { leaveType: value },
      });
    }
    return value as LeaveType;
  }

  private parseDaySession(value: LeaveDaySession | string | undefined): LeaveDaySession {
    if (value === undefined || value === null || value === '') {
      return LeaveDaySession.FULL;
    }
    if (!Object.values(LeaveDaySession).includes(value as LeaveDaySession)) {
      throw new BadRequestException({
        message: 'hr.leave.invalidDaySession',
        args: { daySession: value },
      });
    }
    return value as LeaveDaySession;
  }

  private assertDaySessionRules(
    daySession: LeaveDaySession,
    startDate: string,
    endDate: string,
    days: number,
  ): void {
    if (daySession === LeaveDaySession.FULL) return;
    if (startDate !== endDate) {
      throw new BadRequestException('hr.leave.halfDayRequiresSameDate');
    }
    if (Math.abs(days - 0.5) > 1e-9) {
      throw new BadRequestException('hr.leave.halfDayRequiresHalfDay');
    }
  }

  private requirePositiveDays(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException('hr.leave.daysPositive');
    }
    const rounded = round4(n);
    if (!(rounded > 0)) {
      throw new BadRequestException('hr.leave.daysPositive');
    }
    return rounded;
  }

  private assertDaysWithinRange(startDate: string, endDate: string, days: number): void {
    const span = inclusiveDayCount(startDate, endDate);
    if (days - span > 1e-9) {
      throw new BadRequestException({
        message: 'hr.leave.daysExceedSpan',
        args: { span },
      });
    }
  }

  private normalizeReason(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 500) {
      throw new BadRequestException('hr.leave.reasonTooLong');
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
      daySession: row.daySession ?? LeaveDaySession.FULL,
      reason: row.reason ?? null,
      status: row.status,
    };
  }
}
