import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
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
  OvertimeRequestEntity,
  PayrollRunEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireIsoDate, round4, yearMonthOf } from './hr-date.util.js';
import { HrEmployeeService } from './hr-employee.service.js';

@Injectable()
export class OvertimeRequestService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly employees: HrEmployeeService,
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
    return this.transition(
      tenantId,
      id,
      OvertimeRequestStatus.DRAFT,
      OvertimeRequestStatus.SUBMITTED,
    );
  }

  async approve(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.transition(
      tenantId,
      id,
      OvertimeRequestStatus.SUBMITTED,
      OvertimeRequestStatus.APPROVED,
    );
  }

  async reject(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.transition(
      tenantId,
      id,
      OvertimeRequestStatus.SUBMITTED,
      OvertimeRequestStatus.REJECTED,
    );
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
      if (row.status === OvertimeRequestStatus.APPROVED) {
        const { year, month } = yearMonthOf(row.workDate);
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
            `Cannot change approved overtime in posted payroll month ${year}-${String(month).padStart(2, '0')}`,
          );
        }
      }
      row.status = OvertimeRequestStatus.CANCELLED;
      return this.toDto(await repo.save(row));
    });
  }

  private async transition(
    tenantId: string,
    id: string,
    from: OvertimeRequestStatus,
    to: OvertimeRequestStatus,
  ): Promise<OvertimeRequestDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(OvertimeRequestEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) throw new NotFoundException('Overtime request not found');
      if (row.status !== from) {
        throw new BadRequestException(
          `Cannot move overtime request from ${row.status} to ${to}`,
        );
      }
      row.status = to;
      return this.toDto(await repo.save(row));
    });
  }

  private requirePositiveHours(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException('hours must be a positive number');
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
