import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import type {
  CreateOvertimeRequestRequest,
  ListOvertimeRequestsQuery,
  OvertimeRequestDto,
  PageMeta,
  UpdateOvertimeRequestRequest,
} from '@silky/contracts';
import {
  ApprovalRequestEntity,
  OvertimeRequestEntity,
  PayrollRunEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { requireIsoDate, round4, yearMonthOf } from './hr-date.util.js';
import { HrEmployeeService } from './hr-employee.service.js';

@Injectable()
export class OvertimeRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly employees: HrEmployeeService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(OvertimeRequestEntity)
    private readonly overtimeRequests: Repository<OvertimeRequestEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListOvertimeRequestsQuery = {},
  ): Promise<{ items: OvertimeRequestDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.overtimeRequests
      .createQueryBuilder('ot')
      .where('ot.tenantId = :tenantId', { tenantId });
    if (query.employeeId) {
      qb.andWhere('ot.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    if (query.status) {
      if (!Object.values(OvertimeRequestStatus).includes(query.status)) {
        throw new BadRequestException(
          `Invalid overtime status: ${query.status}`,
        );
      }
      qb.andWhere('ot.status = :status', { status: query.status });
    }
    if (query.from) {
      qb.andWhere('ot.workDate >= :from', {
        from: requireIsoDate(query.from, 'from'),
      });
    }
    if (query.to) {
      qb.andWhere('ot.workDate <= :to', {
        to: requireIsoDate(query.to, 'to'),
      });
    }
    qb.orderBy('ot.workDate', 'DESC').addOrderBy('ot.createdAt', 'DESC');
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

  async get(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    const row = await this.overtimeRequests.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Overtime request not found');
    return this.toDto(row);
  }

  async create(
    tenantId: string,
    input: CreateOvertimeRequestRequest,
  ): Promise<OvertimeRequestDto> {
    await this.employees.requireActiveEmployee(tenantId, input.employeeId);
    const workDate = requireIsoDate(input.workDate, 'workDate');
    const hours = this.requirePositiveHours(input.hours);
    const saved = await this.overtimeRequests.save(
      this.overtimeRequests.create({
        tenantId,
        number: nextDocumentNumber('OT'),
        employeeId: input.employeeId,
        workDate,
        hours: String(hours),
        reason: this.normalizeReason(input.reason),
        status: OvertimeRequestStatus.DRAFT,
      }),
    );
    return this.toDto(saved);
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateOvertimeRequestRequest,
  ): Promise<OvertimeRequestDto> {
    if (
      input.workDate === undefined &&
      input.hours === undefined &&
      input.reason === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OvertimeRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Overtime request not found');
      if (row.status !== OvertimeRequestStatus.DRAFT) {
        throw new BadRequestException(
          'Only DRAFT overtime requests can be updated',
        );
      }
      if (input.workDate !== undefined) {
        row.workDate = requireIsoDate(input.workDate, 'workDate');
      }
      if (input.hours !== undefined) {
        row.hours = String(this.requirePositiveHours(input.hours));
      }
      if (input.reason !== undefined) {
        row.reason = this.normalizeReason(input.reason);
      }
      return this.toDto(await repo.save(row));
    });
  }

  async delete(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OvertimeRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Overtime request not found');
      if (row.status !== OvertimeRequestStatus.DRAFT) {
        throw new BadRequestException(
          'Only DRAFT overtime requests can be deleted',
        );
      }
      await repo.remove(row);
    });
  }

  async submit(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OvertimeRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Overtime request not found');
      if (row.status !== OvertimeRequestStatus.DRAFT) {
        throw new BadRequestException(
          `Cannot move overtime request from ${row.status} to ${OvertimeRequestStatus.SUBMITTED}`,
        );
      }
      row.status = OvertimeRequestStatus.SUBMITTED;
      await repo.save(row);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.OVERTIME_REQUEST,
          documentId: row.id,
          documentAmount: null,
        },
        manager,
      );
      return this.toDto(row);
    });
  }

  async approve(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    const pending = await this.requirePendingApproval(tenantId, id);
    const approvalService = await this.approvalService();
    await approvalService.approve(tenantId, pending.id, {});
    return this.get(tenantId, id);
  }

  async reject(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    const pending = await this.requirePendingApproval(tenantId, id);
    const approvalService = await this.approvalService();
    await approvalService.reject(tenantId, pending.id, {});
    return this.get(tenantId, id);
  }

  async applyApprovedOvertimeRequest(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const repo = manager.getRepository(OvertimeRequestEntity);
    const row = await findOneForUpdate(manager, repo, { id, tenantId });
    if (!row) throw new NotFoundException('Overtime request not found');
    if (row.status !== OvertimeRequestStatus.SUBMITTED) {
      throw new BadRequestException(
        `Cannot approve overtime request in status ${row.status}`,
      );
    }
    row.status = OvertimeRequestStatus.APPROVED;
    await repo.save(row);
  }

  async revertOvertimeRequestApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const repo = manager.getRepository(OvertimeRequestEntity);
    const row = await findOneForUpdate(manager, repo, { id, tenantId });
    if (!row) throw new NotFoundException('Overtime request not found');
    if (row.status !== OvertimeRequestStatus.SUBMITTED) {
      throw new BadRequestException(
        `Cannot revert overtime request approval in status ${row.status}`,
      );
    }
    row.status = OvertimeRequestStatus.DRAFT;
    await repo.save(row);
  }

  async cancel(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OvertimeRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Overtime request not found');
      if (
        row.status !== OvertimeRequestStatus.DRAFT &&
        row.status !== OvertimeRequestStatus.SUBMITTED &&
        row.status !== OvertimeRequestStatus.APPROVED
      ) {
        throw new BadRequestException(
          `Cannot cancel overtime request in status ${row.status}`,
        );
      }
      if (row.status === OvertimeRequestStatus.SUBMITTED) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.OVERTIME_REQUEST,
          row.id,
          manager,
        );
      }
      if (row.status === OvertimeRequestStatus.APPROVED) {
        const { year, month } = yearMonthOf(row.workDate);
        const posted = await manager.getRepository(PayrollRunEntity).findOne({
          where: {
            tenantId,
            year,
            month,
            status: In([PayrollRunStatus.POSTED, PayrollRunStatus.PAID]),
          },
        });
        if (posted) {
          throw new BadRequestException(
            `Cannot change approved overtime in posted payroll month ${year}-${String(month).padStart(2, '0')}`,
          );
        }
      }
      row.status = OvertimeRequestStatus.CANCELLED;
      return this.toDto(await repo.save(row));
    });
  }

  /** Lazy resolve avoids ESM cycle with ApprovalService → HrService. */
  private async approvalService() {
    const { ApprovalService } = await import(
      '../approval/approval.service.js'
    );
    return this.moduleRef.get(ApprovalService, { strict: false });
  }

  private async requirePendingApproval(
    tenantId: string,
    documentId: string,
  ): Promise<ApprovalRequestEntity> {
    const pending = await this.dataSource
      .getRepository(ApprovalRequestEntity)
      .findOne({
        where: {
          tenantId,
          documentType: ApprovalDocumentType.OVERTIME_REQUEST,
          documentId,
          status: ApprovalRequestStatus.PENDING,
        },
      });
    if (!pending) {
      throw new BadRequestException(
        'No PENDING approval request for this overtime request',
      );
    }
    return pending;
  }

  private requirePositiveHours(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException('hours must be a positive number');
    }
    const rounded = round4(n);
    if (!(rounded > 0)) {
      throw new BadRequestException('hours must be a positive number');
    }
    return rounded;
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

  private toDto(row: OvertimeRequestEntity): OvertimeRequestDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      employeeId: row.employeeId,
      workDate: row.workDate,
      hours: Number(row.hours),
      reason: row.reason ?? null,
      status: row.status,
    };
  }
}
