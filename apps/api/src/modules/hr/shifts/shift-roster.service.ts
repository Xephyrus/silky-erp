import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { EmployeeStatus } from '@silky/common';
import type {
  ClearShiftRosterRequest,
  ListShiftRosterQuery,
  ShiftRosterEntryDto,
  UpsertShiftRosterRequest,
} from '@silky/contracts';
import { EmployeeEntity, ShiftRosterEntryEntity, WorkShiftEntity } from '@silky/database';
import {
  assertPayrollMonthNotActive,
  assertPayrollRangeNotActive,
} from '../payroll/payroll-month-lock.util.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class ShiftRosterService {
  constructor(
    @InjectRepository(ShiftRosterEntryEntity)
    private readonly roster: Repository<ShiftRosterEntryEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(WorkShiftEntity)
    private readonly shifts: Repository<WorkShiftEntity>,
  ) {}

  async list(tenantId: string, query: ListShiftRosterQuery): Promise<ShiftRosterEntryDto[]> {
    const from = this.requireIsoDate(query.from, 'from');
    const to = this.requireIsoDate(query.to, 'to');
    if (from > to) {
      throw new BadRequestException('hr.roster.fromOnOrBeforeTo');
    }
    const qb = this.roster
      .createQueryBuilder('r')
      .where('r.tenantId = :tenantId', { tenantId })
      .andWhere('r.workDate >= :from', { from })
      .andWhere('r.workDate <= :to', { to })
      .orderBy('r.workDate', 'ASC')
      .addOrderBy('r.employeeId', 'ASC');
    if (query.employeeId) {
      qb.andWhere('r.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    const rows = await qb.getMany();
    const shiftIds = [
      ...new Set(rows.map((r) => r.shiftId).filter((id): id is string => Boolean(id))),
    ];
    const shifts =
      shiftIds.length === 0
        ? []
        : await this.shifts.find({
            where: { tenantId, id: In(shiftIds) },
          });
    const codeById = new Map(shifts.map((s) => [s.id, s.code]));
    return rows.map((row) => this.toDto(row, codeById));
  }

  async upsert(tenantId: string, input: UpsertShiftRosterRequest): Promise<ShiftRosterEntryDto[]> {
    const entries = Array.isArray(input.entries) ? input.entries : [];
    if (entries.length === 0) {
      throw new BadRequestException('hr.roster.entriesRequired');
    }
    if (entries.length > 500) {
      throw new BadRequestException('hr.roster.entriesTooMany');
    }

    const employeeIds = [...new Set(entries.map((e) => String(e.employeeId ?? '').trim()))];
    const employees = await this.employees.find({
      where: {
        tenantId,
        id: In(employeeIds),
        status: EmployeeStatus.ACTIVE,
      },
    });
    const empSet = new Set(employees.map((e) => e.id));

    const shiftIds = [
      ...new Set(
        entries
          .map((e) => e.shiftId)
          .filter((id): id is string => id != null && String(id).trim() !== '')
          .map((id) => String(id).trim()),
      ),
    ];
    const shifts =
      shiftIds.length === 0
        ? []
        : await this.shifts.find({
            where: { tenantId, id: In(shiftIds), isActive: true },
          });
    const shiftSet = new Set(shifts.map((s) => s.id));
    const codeById = new Map(shifts.map((s) => [s.id, s.code]));

    const workDates = [
      ...new Set(entries.map((e) => this.requireIsoDate(e.workDate, 'workDate'))),
    ].sort();
    for (const workDate of workDates) {
      await assertPayrollMonthNotActive(
        tenantId,
        workDate,
        this.roster.manager,
        'hr.roster.payrollMonthLock',
      );
    }

    const saved: ShiftRosterEntryEntity[] = [];
    for (const raw of entries) {
      const employeeId = String(raw.employeeId ?? '').trim();
      if (!empSet.has(employeeId)) {
        throw new BadRequestException({
          message: 'hr.roster.employeeNotFoundOrInactive',
          args: { employeeId },
        });
      }
      const workDate = this.requireIsoDate(raw.workDate, 'workDate');
      let shiftId: string | null = null;
      if (raw.shiftId != null && String(raw.shiftId).trim() !== '') {
        shiftId = String(raw.shiftId).trim();
        if (!shiftSet.has(shiftId)) {
          throw new BadRequestException({
            message: 'hr.roster.shiftNotFoundOrInactive',
            args: { shiftId },
          });
        }
      }

      let row = await this.roster.findOne({
        where: { tenantId, employeeId, workDate },
      });
      if (row) {
        row.shiftId = shiftId;
      } else {
        row = this.roster.create({
          tenantId,
          employeeId,
          workDate,
          shiftId,
        });
      }
      saved.push(await this.roster.save(row));
    }

    return saved.map((row) => this.toDto(row, codeById));
  }

  async clear(tenantId: string, input: ClearShiftRosterRequest): Promise<{ deleted: number }> {
    const from = this.requireIsoDate(input.from, 'from');
    const to = this.requireIsoDate(input.to, 'to');
    if (from > to) {
      throw new BadRequestException('hr.roster.fromOnOrBeforeTo');
    }
    await assertPayrollRangeNotActive(
      tenantId,
      from,
      to,
      this.roster.manager,
      'hr.roster.payrollMonthLock',
    );
    const qb = this.roster
      .createQueryBuilder()
      .delete()
      .from(ShiftRosterEntryEntity)
      .where('tenant_id = :tenantId', { tenantId })
      .andWhere('work_date >= :from', { from })
      .andWhere('work_date <= :to', { to });
    if (input.employeeId) {
      qb.andWhere('employee_id = :employeeId', {
        employeeId: input.employeeId,
      });
    }
    const result = await qb.execute();
    return { deleted: Number(result.affected ?? 0) };
  }

  async listInRange(
    tenantId: string,
    employeeIds: string[],
    from: string,
    to: string,
  ): Promise<ShiftRosterEntryEntity[]> {
    if (employeeIds.length === 0) return [];
    return this.roster
      .createQueryBuilder('r')
      .where('r.tenantId = :tenantId', { tenantId })
      .andWhere('r.employeeId IN (:...employeeIds)', { employeeIds })
      .andWhere('r.workDate >= :from', { from })
      .andWhere('r.workDate <= :to', { to })
      .getMany();
  }

  /** Roster rows that still point at this shift (delete guard). */
  async countByShift(tenantId: string, shiftId: string): Promise<number> {
    return this.roster.count({ where: { tenantId, shiftId } });
  }

  private requireIsoDate(value: unknown, field: string): string {
    const raw = String(value ?? '').trim();
    if (!ISO_DATE.test(raw)) {
      throw new BadRequestException({
        message: 'hr.roster.invalidDate',
        args: { field },
      });
    }
    const [y, m, d] = raw.split('-').map((p) => Number(p));
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      throw new BadRequestException({
        message: 'hr.roster.invalidDate',
        args: { field },
      });
    }
    return raw;
  }

  private toDto(row: ShiftRosterEntryEntity, codeById: Map<string, string>): ShiftRosterEntryDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      employeeId: row.employeeId,
      workDate: row.workDate,
      shiftId: row.shiftId,
      shiftCode: row.shiftId ? (codeById.get(row.shiftId) ?? null) : null,
    };
  }
}
