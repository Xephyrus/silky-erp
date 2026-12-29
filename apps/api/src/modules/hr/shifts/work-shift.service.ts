import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, EmployeeStatus, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreateWorkShiftRequest,
  ListShiftAttendanceReportQuery,
  ListWorkShiftsQuery,
  Paginated,
  ShiftAttendanceReportRowDto,
  UpdateWorkShiftRequest,
  WorkShiftDto,
} from '@silky/contracts';
import { EmployeeEntity, PunchEventEntity, WorkShiftEntity } from '@silky/database';
import { businessIsoDate } from '../../../common/business-date.js';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import {
  assertHhMm,
  collectPunchesForShiftDay,
  evaluateShiftDay,
  resolveShiftForDay,
} from './shift-attendance.util.js';
import { effectiveShiftRange } from './shift-range.util.js';
import {
  INITIAL_SHIFT_RULE_EFFECTIVE_FROM,
  appendShiftRuleVersion,
  latestShiftRule,
  resolveShiftRuleForDate,
  shiftRuleFieldsEqual,
  shiftRuleFieldsFromRow,
  shiftRuleHistoryFromRow,
} from './shift-rule-history.util.js';
import { HrHolidayService } from './hr-holiday.service.js';
import { ShiftRosterService } from './shift-roster.service.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class WorkShiftService {
  constructor(
    @InjectRepository(WorkShiftEntity)
    private readonly shifts: Repository<WorkShiftEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(PunchEventEntity)
    private readonly punches: Repository<PunchEventEntity>,
    private readonly roster: ShiftRosterService,
    private readonly holidays: HrHolidayService,
  ) {}

  async list(tenantId: string, query: ListWorkShiftsQuery = {}): Promise<Paginated<WorkShiftDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.shifts.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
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

  async create(tenantId: string, input: CreateWorkShiftRequest): Promise<WorkShiftDto> {
    const code = this.requireCode(input.code);
    const name = this.requireName(input.name);
    const startTime = this.requireTime(input.startTime, 'startTime');
    const endTime = this.requireTime(input.endTime, 'endTime');
    const breakMinutes = this.requireNonNegInt(input.breakMinutes, 'breakMinutes');
    const lateGraceMinutes = this.requireNonNegInt(input.lateGraceMinutes, 'lateGraceMinutes');
    const earlyLeaveGraceMinutes = this.requireNonNegInt(
      input.earlyLeaveGraceMinutes,
      'earlyLeaveGraceMinutes',
    );
    const workWeekdays = this.requireWeekdays(input.workWeekdays);
    const payrollDeductAnomalies = input.payrollDeductAnomalies === true;
    try {
      const saved = await this.shifts.save(
        this.shifts.create({
          tenantId,
          code,
          name,
          startTime,
          endTime,
          breakMinutes,
          lateGraceMinutes,
          earlyLeaveGraceMinutes,
          workWeekdays,
          isActive: input.isActive !== false,
          payrollDeductAnomalies,
          penaltyRuleHistoryJson: JSON.stringify([
            {
              effectiveFrom: INITIAL_SHIFT_RULE_EFFECTIVE_FROM,
              ...shiftRuleFieldsFromRow({
                startTime,
                endTime,
                breakMinutes,
                lateGraceMinutes,
                earlyLeaveGraceMinutes,
                workWeekdays,
                payrollDeductAnomalies,
              }),
            },
          ]),
        }),
      );
      return this.toDto(saved);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException({
          message: 'hr.shift.codeExists',
          args: { code },
        });
      }
      throw err;
    }
  }

  async update(tenantId: string, id: string, input: UpdateWorkShiftRequest): Promise<WorkShiftDto> {
    const row = await this.requireShift(tenantId, id);
    const previousHistory = shiftRuleHistoryFromRow(row);
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.startTime === undefined &&
      input.endTime === undefined &&
      input.breakMinutes === undefined &&
      input.lateGraceMinutes === undefined &&
      input.earlyLeaveGraceMinutes === undefined &&
      input.workWeekdays === undefined &&
      input.isActive === undefined &&
      input.payrollDeductAnomalies === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) row.code = this.requireCode(input.code);
    if (input.name !== undefined) row.name = this.requireName(input.name);
    if (input.startTime !== undefined) {
      row.startTime = this.requireTime(input.startTime, 'startTime');
    }
    if (input.endTime !== undefined) {
      row.endTime = this.requireTime(input.endTime, 'endTime');
    }
    if (input.breakMinutes !== undefined) {
      row.breakMinutes = this.requireNonNegInt(input.breakMinutes, 'breakMinutes');
    }
    if (input.lateGraceMinutes !== undefined) {
      row.lateGraceMinutes = this.requireNonNegInt(input.lateGraceMinutes, 'lateGraceMinutes');
    }
    if (input.earlyLeaveGraceMinutes !== undefined) {
      row.earlyLeaveGraceMinutes = this.requireNonNegInt(
        input.earlyLeaveGraceMinutes,
        'earlyLeaveGraceMinutes',
      );
    }
    if (input.workWeekdays !== undefined) {
      row.workWeekdays = this.requireWeekdays(input.workWeekdays);
    }
    if (input.isActive !== undefined) {
      row.isActive = Boolean(input.isActive);
    }
    if (input.payrollDeductAnomalies !== undefined) {
      row.payrollDeductAnomalies = Boolean(input.payrollDeductAnomalies);
    }
    const nextFields = shiftRuleFieldsFromRow(row);
    const latest = latestShiftRule(previousHistory);
    if (!latest || !shiftRuleFieldsEqual(latest, nextFields)) {
      const effectiveFrom =
        input.ruleEffectiveFrom !== undefined
          ? this.requireIsoDate(input.ruleEffectiveFrom, 'ruleEffectiveFrom')
          : businessIsoDate(new Date());
      if (latest && effectiveFrom < latest.effectiveFrom) {
        throw new BadRequestException({
          message: 'hr.shift.ruleEffectiveBeforePrevious',
          args: { date: latest.effectiveFrom },
        });
      }
      row.penaltyRuleHistoryJson = JSON.stringify(
        appendShiftRuleVersion(previousHistory, { effectiveFrom, ...nextFields }),
      );
    }
    try {
      return this.toDto(await this.shifts.save(row));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException({
          message: 'hr.shift.codeExists',
          args: { code: row.code },
        });
      }
      throw err;
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const row = await this.requireShift(tenantId, id);
    const defaultLinked = await this.employees.count({
      where: { tenantId, defaultShiftId: id },
    });
    const rosterLinked = await this.roster.countByShift(tenantId, id);
    const linked = defaultLinked + rosterLinked;
    if (linked > 0) {
      throw new BadRequestException({
        message: 'hr.shift.inUse',
        args: { count: linked },
      });
    }
    await this.shifts.remove(row);
  }

  /**
   * Daily shift-vs-punch compare for ACTIVE employees (console report).
   */
  async shiftReport(
    tenantId: string,
    query: ListShiftAttendanceReportQuery,
  ): Promise<ShiftAttendanceReportRowDto[]> {
    const from = this.requireIsoDate(query.from, 'from');
    const to = this.requireIsoDate(query.to, 'to');
    if (from > to) {
      throw new BadRequestException('hr.shift.reportFromOnOrBeforeTo');
    }

    const empWhere: {
      tenantId: string;
      status: EmployeeStatus;
      id?: string;
    } = {
      tenantId,
      status: EmployeeStatus.ACTIVE,
    };
    if (query.employeeId) {
      empWhere.id = query.employeeId;
    }
    const employees = await this.employees.find({
      where: empWhere,
      order: { code: 'ASC' },
    });
    return this.compareRangeForEmployees(tenantId, from, to, employees);
  }

  /**
   * Compare for an explicit employee set (payroll: includes mid-month leavers).
   */
  async compareRangeForEmployees(
    tenantId: string,
    from: string,
    to: string,
    employees: EmployeeEntity[],
    options: { clipToEmployment?: boolean; maxDate?: string } = {},
  ): Promise<ShiftAttendanceReportRowDto[]> {
    if (employees.length === 0) return [];

    const employeeIds = employees.map((e) => e.id);
    const rosterRows = await this.roster.listInRange(tenantId, employeeIds, from, to);
    const rosterByEmpDate = new Map(
      rosterRows.map((r) => [`${r.employeeId}:${r.workDate}`, r] as const),
    );

    const shiftIds = [
      ...new Set(
        [...employees.map((e) => e.defaultShiftId), ...rosterRows.map((r) => r.shiftId)].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ];
    const shifts =
      shiftIds.length === 0
        ? []
        : await this.shifts.find({
            where: { tenantId, id: In(shiftIds) },
          });
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const ruleHistoryById = new Map(
      shifts.map((shift) => [shift.id, shiftRuleHistoryFromRow(shift)] as const),
    );
    const holidayDates = await this.holidays.dateSet(tenantId, from, to);

    // from-1: early-shift pad may pull prior-day late punches; to+1: overnight out.
    const punchFrom = addIsoDaysLocal(from, -1);
    const punchTo = addIsoDaysLocal(to, 1);
    const punchRows = await this.punches
      .createQueryBuilder('p')
      .where('p.tenantId = :tenantId', { tenantId })
      .andWhere('p.employeeId IN (:...employeeIds)', { employeeIds })
      .andWhere('p.workDate >= :punchFrom', { punchFrom })
      .andWhere('p.workDate <= :punchTo', { punchTo })
      .orderBy('p.punchedAt', 'ASC')
      .getMany();

    const punchesByEmp = new Map<string, Date[]>();
    for (const punch of punchRows) {
      const bucket = punchesByEmp.get(punch.employeeId) ?? [];
      bucket.push(punch.punchedAt);
      punchesByEmp.set(punch.employeeId, bucket);
    }

    const rows: ShiftAttendanceReportRowDto[] = [];
    for (const emp of employees) {
      const range = effectiveShiftRange({
        from,
        to,
        hireDate: options.clipToEmployment ? emp.hireDate : null,
        terminationDate: options.clipToEmployment ? emp.terminationDate : null,
        maxDate: options.maxDate ?? null,
      });
      if (!range) continue;
      const dates = eachIsoDateInclusive(range.from, range.to);
      const empPunches = punchesByEmp.get(emp.id) ?? [];
      for (const workDate of dates) {
        if (holidayDates.has(workDate)) {
          rows.push({
            employeeId: emp.id,
            employeeCode: emp.code,
            employeeName: emp.name,
            workDate,
            shiftId: null,
            shiftCode: null,
            source: 'HOLIDAY',
            kind: 'HOLIDAY',
            firstPunchAt: null,
            lastPunchAt: null,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            workedMinutes: 0,
            expectedMinutes: 0,
            payrollDeductAnomalies: false,
          });
          continue;
        }
        const roster = rosterByEmpDate.get(`${emp.id}:${workDate}`);
        const resolved = resolveShiftForDay({
          hasRoster: Boolean(roster),
          rosterShiftId: roster?.shiftId,
          defaultShiftId: emp.defaultShiftId,
        });

        if (resolved.source === 'OFF') {
          rows.push({
            employeeId: emp.id,
            employeeCode: emp.code,
            employeeName: emp.name,
            workDate,
            shiftId: null,
            shiftCode: null,
            source: 'OFF',
            kind: 'OFF',
            firstPunchAt: null,
            lastPunchAt: null,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            workedMinutes: 0,
            expectedMinutes: 0,
            payrollDeductAnomalies: false,
          });
          continue;
        }

        const shift = resolved.shiftId ? (shiftById.get(resolved.shiftId) ?? null) : null;
        if (!shift || !shift.isActive) {
          rows.push({
            employeeId: emp.id,
            employeeCode: emp.code,
            employeeName: emp.name,
            workDate,
            shiftId: null,
            shiftCode: null,
            source: 'NO_SHIFT',
            kind: 'NO_SHIFT',
            firstPunchAt: null,
            lastPunchAt: null,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            workedMinutes: 0,
            expectedMinutes: 0,
            payrollDeductAnomalies: false,
          });
          continue;
        }

        const rule =
          resolveShiftRuleForDate(ruleHistoryById.get(shift.id) ?? [], workDate) ??
          shiftRuleFieldsFromRow(shift);
        const shiftWindow = {
          startTime: rule.startTime,
          endTime: rule.endTime,
          breakMinutes: rule.breakMinutes,
          lateGraceMinutes: rule.lateGraceMinutes,
          earlyLeaveGraceMinutes: rule.earlyLeaveGraceMinutes,
          workWeekdays: rule.workWeekdays,
        };
        const dayPunches = collectPunchesForShiftDay({
          workDate,
          shift: shiftWindow,
          punches: empPunches,
        });

        const evalResult = evaluateShiftDay({
          shift: shiftWindow,
          workDate,
          punches: dayPunches,
          ignoreWeekdayMask: resolved.ignoreWeekdayMask,
        });
        rows.push({
          employeeId: emp.id,
          employeeCode: emp.code,
          employeeName: emp.name,
          workDate,
          shiftId: shift.id,
          shiftCode: shift.code,
          source: resolved.source,
          kind: evalResult.kind,
          firstPunchAt: evalResult.firstPunchAt ? evalResult.firstPunchAt.toISOString() : null,
          lastPunchAt: evalResult.lastPunchAt ? evalResult.lastPunchAt.toISOString() : null,
          lateMinutes: evalResult.lateMinutes,
          earlyLeaveMinutes: evalResult.earlyLeaveMinutes,
          workedMinutes: evalResult.workedMinutes,
          expectedMinutes: evalResult.expectedMinutes,
          payrollDeductAnomalies: rule.payrollDeductAnomalies === true,
        });
      }
    }
    return rows;
  }

  private async requireShift(tenantId: string, id: string): Promise<WorkShiftEntity> {
    const row = await this.shifts.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.shift.notFound');
    return row;
  }

  private requireCode(value: string): string {
    const code = String(value ?? '').trim();
    if (!code) throw new BadRequestException('hr.shift.codeRequired');
    if (code.length > 64) {
      throw new BadRequestException('hr.shift.codeTooLong');
    }
    return code;
  }

  private requireName(value: string): string {
    const name = String(value ?? '').trim();
    if (!name) throw new BadRequestException('hr.shift.nameRequired');
    if (name.length > 200) {
      throw new BadRequestException('hr.shift.nameTooLong');
    }
    return name;
  }

  private requireTime(value: string, field: string): string {
    try {
      return assertHhMm(value, field);
    } catch {
      throw new BadRequestException({
        message: 'hr.shift.invalidTime',
        args: { field },
      });
    }
  }

  private requireNonNegInt(value: number | undefined, field: string): number {
    if (value === undefined || value === null) return 0;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) {
      throw new BadRequestException({
        message: 'hr.shift.nonNegInt',
        args: { field },
      });
    }
    return n;
  }

  private requireWeekdays(value: number | undefined): number {
    if (value === undefined || value === null) return 31;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 127) {
      throw new BadRequestException('hr.shift.invalidWeekdays');
    }
    return n;
  }

  private requireIsoDate(value: string, field: string): string {
    const v = String(value ?? '').trim();
    const parsed = new Date(`${v}T00:00:00.000Z`);
    if (
      !ISO_DATE.test(v) ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== v
    ) {
      throw new BadRequestException({
        message: 'hr.shift.invalidDate',
        args: { field },
      });
    }
    return v;
  }

  private toDto(row: WorkShiftEntity): WorkShiftDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      startTime: row.startTime,
      endTime: row.endTime,
      breakMinutes: row.breakMinutes,
      lateGraceMinutes: row.lateGraceMinutes,
      earlyLeaveGraceMinutes: row.earlyLeaveGraceMinutes,
      workWeekdays: row.workWeekdays,
      isActive: row.isActive,
      payrollDeductAnomalies: row.payrollDeductAnomalies === true,
      ruleHistory: shiftRuleHistoryFromRow(row),
    };
  }
}

function eachIsoDateInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  const cursor = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  while (cursor.getTime() <= end.getTime()) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

function addIsoDaysLocal(isoDate: string, days: number): string {
  const cursor = new Date(`${isoDate}T00:00:00.000Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}
