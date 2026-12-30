import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { AttendanceStatus, DEFAULT_PAGE_SIZE, EmployeeStatus, MAX_PAGE_SIZE } from '@silky/common';
import type {
  AttendanceRecordDto,
  CreateAttendanceRecordRequest,
  CreateEmployeeRequest,
  EmployeeDto,
  ListAttendanceRecordsQuery,
  ListEmployeesQuery,
  PageMeta,
  Paginated,
  UpdateAttendanceRecordRequest,
  UpdateEmployeeRequest,
} from '@silky/contracts';
import {
  AttendanceRecordEntity,
  EmployeeEntity,
  OrganizationEntity,
  UserEntity,
  WorkShiftEntity,
} from '@silky/database';
import { businessTodayIsoDate } from '../../../common/business-date.js';
import { requireIsoDate, round4 } from '../hr-date.util.js';
import { assertPayrollMonthNotActive } from '../payroll/payroll-month-lock.util.js';

@Injectable()
export class HrEmployeeService {
  constructor(
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(AttendanceRecordEntity)
    private readonly attendanceRecords: Repository<AttendanceRecordEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(WorkShiftEntity)
    private readonly workShifts: Repository<WorkShiftEntity>,
  ) {}

  async listEmployees(
    tenantId: string,
    query: ListEmployeesQuery = {},
  ): Promise<Paginated<EmployeeDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const where = query.deletedOnly ? { tenantId, deletedAt: Not(IsNull()) } : { tenantId };
    const [rows, total] = await this.employees.findAndCount({
      where,
      withDeleted: Boolean(query.deletedOnly),
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toEmployeeDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getEmployee(tenantId: string, employeeId: string): Promise<EmployeeDto> {
    return this.toEmployeeDto(await this.requireEmployee(tenantId, employeeId));
  }

  async createEmployee(tenantId: string, input: CreateEmployeeRequest): Promise<EmployeeDto> {
    const code = input.code?.trim() ?? '';
    const name = input.name?.trim() ?? '';
    if (!code || !name) {
      throw new BadRequestException('hr.employee.codeNameRequired');
    }
    await this.assertUniqueEmployeeCode(tenantId, code);
    const organizationId = await this.assertOrganization(tenantId, input.organizationId);
    const userId = await this.normalizeUserId(tenantId, input.userId);
    const status = this.parseEmployeeStatus(input.status ?? EmployeeStatus.ACTIVE);
    const hireDate = this.normalizeOptionalDate(input.hireDate, 'hireDate');
    let terminationDate = this.normalizeOptionalDate(input.terminationDate, 'terminationDate');
    if (status === EmployeeStatus.INACTIVE && !terminationDate) {
      terminationDate = businessTodayIsoDate();
    }
    this.assertTerminationNotBeforeHire(hireDate, terminationDate);
    const saved = await this.employees.save(
      this.employees.create({
        tenantId,
        code,
        name,
        organizationId,
        userId,
        status,
        hireDate,
        terminationDate,
        phone: this.normalizeOptionalText(input.phone, 64),
        email: this.normalizeOptionalText(input.email, 320),
        notes: this.normalizeOptionalText(input.notes, 500),
        baseSalary: this.normalizeBaseSalary(input.baseSalary),
        pieceRate: this.normalizeNonNegativeRate(
          input.pieceRate,
          'hr.employee.pieceRateNonNegative',
        ),
        commissionRate: this.normalizeCommissionRate(input.commissionRate),
        contributionBase: this.normalizeNonNegativeRate(
          input.contributionBase,
          'hr.employee.contributionBaseNonNegative',
        ),
        siEmployeeRate: this.normalizePercentRate(input.siEmployeeRate, 'hr.employee.siRateRange'),
        siEmployerRate: this.normalizePercentRate(input.siEmployerRate, 'hr.employee.siRateRange'),
        hfEmployeeRate: this.normalizePercentRate(input.hfEmployeeRate, 'hr.employee.hfRateRange'),
        hfEmployerRate: this.normalizePercentRate(input.hfEmployerRate, 'hr.employee.hfRateRange'),
        defaultShiftId: await this.normalizeDefaultShiftId(tenantId, input.defaultShiftId),
      }),
    );
    return this.toEmployeeDto(saved);
  }

  async updateEmployee(
    tenantId: string,
    employeeId: string,
    input: UpdateEmployeeRequest,
  ): Promise<EmployeeDto> {
    const row = await this.requireEmployee(tenantId, employeeId);
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.organizationId === undefined &&
      input.userId === undefined &&
      input.status === undefined &&
      input.hireDate === undefined &&
      input.terminationDate === undefined &&
      input.phone === undefined &&
      input.email === undefined &&
      input.notes === undefined &&
      input.baseSalary === undefined &&
      input.pieceRate === undefined &&
      input.commissionRate === undefined &&
      input.contributionBase === undefined &&
      input.siEmployeeRate === undefined &&
      input.siEmployerRate === undefined &&
      input.hfEmployeeRate === undefined &&
      input.hfEmployerRate === undefined &&
      input.defaultShiftId === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      if (!code) {
        throw new BadRequestException('hr.employee.codeRequired');
      }
      await this.assertUniqueEmployeeCode(tenantId, code, employeeId);
      row.code = code;
    }
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) {
        throw new BadRequestException('hr.employee.nameRequired');
      }
      row.name = name;
    }
    if (input.organizationId !== undefined) {
      row.organizationId = await this.assertOrganization(tenantId, input.organizationId);
    }
    if (input.userId !== undefined) {
      row.userId = await this.normalizeUserId(tenantId, input.userId, employeeId);
    }
    if (input.status !== undefined) {
      row.status = this.parseEmployeeStatus(input.status);
    }
    if (input.hireDate !== undefined) {
      row.hireDate = this.normalizeOptionalDate(input.hireDate, 'hireDate');
    }
    if (input.terminationDate !== undefined) {
      row.terminationDate = this.normalizeOptionalDate(input.terminationDate, 'terminationDate');
    }
    if (
      input.status !== undefined &&
      row.status === EmployeeStatus.INACTIVE &&
      input.terminationDate === undefined &&
      !row.terminationDate
    ) {
      row.terminationDate = businessTodayIsoDate();
    }
    if (input.status === EmployeeStatus.ACTIVE && input.terminationDate === undefined) {
      row.terminationDate = null;
    }
    this.assertTerminationNotBeforeHire(row.hireDate, row.terminationDate);
    if (input.phone !== undefined) {
      row.phone = this.normalizeOptionalText(input.phone, 64);
    }
    if (input.email !== undefined) {
      row.email = this.normalizeOptionalText(input.email, 320);
    }
    if (input.notes !== undefined) {
      row.notes = this.normalizeOptionalText(input.notes, 500);
    }
    if (input.baseSalary !== undefined) {
      row.baseSalary = this.normalizeBaseSalary(input.baseSalary);
    }
    if (input.pieceRate !== undefined) {
      row.pieceRate = this.normalizeNonNegativeRate(
        input.pieceRate,
        'hr.employee.pieceRateNonNegative',
      );
    }
    if (input.commissionRate !== undefined) {
      row.commissionRate = this.normalizeCommissionRate(input.commissionRate);
    }
    if (input.contributionBase !== undefined) {
      row.contributionBase = this.normalizeNonNegativeRate(
        input.contributionBase,
        'hr.employee.contributionBaseNonNegative',
      );
    }
    if (input.siEmployeeRate !== undefined) {
      row.siEmployeeRate = this.normalizePercentRate(
        input.siEmployeeRate,
        'hr.employee.siRateRange',
      );
    }
    if (input.siEmployerRate !== undefined) {
      row.siEmployerRate = this.normalizePercentRate(
        input.siEmployerRate,
        'hr.employee.siRateRange',
      );
    }
    if (input.hfEmployeeRate !== undefined) {
      row.hfEmployeeRate = this.normalizePercentRate(
        input.hfEmployeeRate,
        'hr.employee.hfRateRange',
      );
    }
    if (input.hfEmployerRate !== undefined) {
      row.hfEmployerRate = this.normalizePercentRate(
        input.hfEmployerRate,
        'hr.employee.hfRateRange',
      );
    }
    if (input.defaultShiftId !== undefined) {
      row.defaultShiftId = await this.normalizeDefaultShiftId(tenantId, input.defaultShiftId);
    }
    return this.toEmployeeDto(await this.employees.save(row));
  }

  async deleteEmployee(tenantId: string, employeeId: string): Promise<void> {
    const row = await this.requireEmployee(tenantId, employeeId);
    // Release userId before soft-delete so the unique (tenantId, userId) slot
    // can be reused by another employee.
    row.userId = null;
    await this.employees.save(row);
    await this.employees.softRemove(row);
  }

  async restoreEmployee(tenantId: string, employeeId: string): Promise<EmployeeDto> {
    const row = await this.employees.findOne({
      where: { id: employeeId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('hr.employee.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('hr.employee.notDeleted');
    }
    await this.employees.recover(row);
    return this.toEmployeeDto(row);
  }

  async listAttendanceRecords(
    tenantId: string,
    query: ListAttendanceRecordsQuery = {},
  ): Promise<{ items: AttendanceRecordDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.attendanceRecords
      .createQueryBuilder('att')
      .where('att.tenantId = :tenantId', { tenantId });

    if (query.employeeId) {
      qb.andWhere('att.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    if (query.from) {
      const from = requireIsoDate(query.from, 'from');
      qb.andWhere('att.workDate >= :from', { from });
    }
    if (query.to) {
      const to = requireIsoDate(query.to, 'to');
      qb.andWhere('att.workDate <= :to', { to });
    }

    qb.orderBy('att.workDate', 'DESC').addOrderBy('att.createdAt', 'DESC');

    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();

    return {
      items: rows.map((row) => this.toAttendanceDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async createAttendanceRecord(
    tenantId: string,
    input: CreateAttendanceRecordRequest,
  ): Promise<AttendanceRecordDto> {
    const employee = await this.requireActiveEmployee(tenantId, input.employeeId);
    const workDate = requireIsoDate(input.workDate, 'workDate');
    await assertPayrollMonthNotActive(
      tenantId,
      workDate,
      this.attendanceRecords.manager,
      'hr.attendance.payrollMonthLock',
    );
    const status = this.parseAttendanceStatus(input.status);
    await this.assertUniqueAttendance(tenantId, employee.id, workDate);
    const saved = await this.attendanceRecords.save(
      this.attendanceRecords.create({
        tenantId,
        employeeId: employee.id,
        workDate,
        status,
        hours: this.normalizeHours(input.hours),
        notes: this.normalizeOptionalText(input.notes, 500),
      }),
    );
    return this.toAttendanceDto(saved);
  }

  async updateAttendanceRecord(
    tenantId: string,
    recordId: string,
    input: UpdateAttendanceRecordRequest,
  ): Promise<AttendanceRecordDto> {
    const row = await this.attendanceRecords.findOne({
      where: { id: recordId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('hr.attendance.notFound');
    }
    if (
      input.workDate === undefined &&
      input.status === undefined &&
      input.hours === undefined &&
      input.notes === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    await this.requireActiveEmployee(tenantId, row.employeeId);
    await assertPayrollMonthNotActive(
      tenantId,
      row.workDate,
      this.attendanceRecords.manager,
      'hr.attendance.payrollMonthLock',
    );
    if (input.workDate !== undefined) {
      const workDate = requireIsoDate(input.workDate, 'workDate');
      await assertPayrollMonthNotActive(
        tenantId,
        workDate,
        this.attendanceRecords.manager,
        'hr.attendance.payrollMonthLock',
      );
      await this.assertUniqueAttendance(tenantId, row.employeeId, workDate, recordId);
      row.workDate = workDate;
    }
    if (input.status !== undefined) {
      row.status = this.parseAttendanceStatus(input.status);
    }
    if (input.hours !== undefined) {
      row.hours = this.normalizeHours(input.hours);
    }
    if (input.notes !== undefined) {
      row.notes = this.normalizeOptionalText(input.notes, 500);
    }
    return this.toAttendanceDto(await this.attendanceRecords.save(row));
  }

  async deleteAttendanceRecord(tenantId: string, recordId: string): Promise<void> {
    const row = await this.attendanceRecords.findOne({
      where: { id: recordId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('hr.attendance.notFound');
    }
    await assertPayrollMonthNotActive(
      tenantId,
      row.workDate,
      this.attendanceRecords.manager,
      'hr.attendance.payrollMonthLock',
    );
    // Hard delete so the unique (tenant, employee, workDate) index can be reused.
    await this.attendanceRecords.remove(row);
  }

  async requireEmployee(tenantId: string, employeeId: string): Promise<EmployeeEntity> {
    const row = await this.employees.findOne({
      where: { id: employeeId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('hr.employee.notFound');
    }
    return row;
  }

  async requireActiveEmployee(tenantId: string, employeeId: string): Promise<EmployeeEntity> {
    const row = await this.requireEmployee(tenantId, employeeId);
    if (row.status !== EmployeeStatus.ACTIVE) {
      throw new BadRequestException('hr.employee.notActive');
    }
    return row;
  }

  private async assertOrganization(
    tenantId: string,
    organizationId: string | undefined,
  ): Promise<string> {
    const id = organizationId?.trim() ?? '';
    if (!id) {
      throw new BadRequestException('hr.employee.orgRequired');
    }
    const org = await this.organizations.findOne({
      where: { id, tenantId },
    });
    if (!org) {
      throw new NotFoundException('hr.employee.orgNotFound');
    }
    return org.id;
  }

  private async normalizeUserId(
    tenantId: string,
    userId: string | null | undefined,
    excludeEmployeeId?: string,
  ): Promise<string | null> {
    if (userId == null) {
      return null;
    }
    const id = userId.trim();
    if (!id) {
      return null;
    }
    const user = await this.users.findOne({ where: { id, tenantId } });
    if (!user) {
      throw new NotFoundException('hr.employee.userNotFound');
    }
    const existing = await this.employees.findOne({
      where: excludeEmployeeId
        ? { tenantId, userId: id, id: Not(excludeEmployeeId) }
        : { tenantId, userId: id },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException('hr.employee.userAlreadyLinked');
    }
    return id;
  }

  private async assertUniqueEmployeeCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.employees.findOne({
      where: excludeId ? { tenantId, code, id: Not(excludeId) } : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException({ message: 'hr.employee.codeExists', args: { code } });
    }
  }

  private async assertUniqueAttendance(
    tenantId: string,
    employeeId: string,
    workDate: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.attendanceRecords.findOne({
      where: excludeId
        ? { tenantId, employeeId, workDate, id: Not(excludeId) }
        : { tenantId, employeeId, workDate },
    });
    if (existing) {
      throw new BadRequestException({
        message: 'hr.attendance.alreadyExists',
        args: { workDate },
      });
    }
  }

  private parseEmployeeStatus(value: EmployeeStatus | string): EmployeeStatus {
    if (!Object.values(EmployeeStatus).includes(value as EmployeeStatus)) {
      throw new BadRequestException({
        message: 'hr.employee.invalidStatus',
        args: { status: value },
      });
    }
    return value as EmployeeStatus;
  }

  private parseAttendanceStatus(value: AttendanceStatus | string): AttendanceStatus {
    if (!Object.values(AttendanceStatus).includes(value as AttendanceStatus)) {
      throw new BadRequestException({
        message: 'hr.attendance.invalidStatus',
        args: { status: value },
      });
    }
    return value as AttendanceStatus;
  }

  private normalizeOptionalDate(value: string | null | undefined, field: string): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    return requireIsoDate(trimmed, field);
  }

  private assertTerminationNotBeforeHire(
    hireDate: string | null,
    terminationDate: string | null,
  ): void {
    if (hireDate && terminationDate && terminationDate < hireDate) {
      throw new BadRequestException('hr.employee.terminationBeforeHire');
    }
  }

  private normalizeBaseSalary(value: number | null | undefined): string | null {
    return this.normalizeNonNegativeRate(value, 'hr.employee.baseSalaryNonNegative');
  }

  private normalizeNonNegativeRate(
    value: number | null | undefined,
    errorKey: string,
  ): string | null {
    if (value == null) {
      return null;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      throw new BadRequestException(errorKey);
    }
    return String(round4(n));
  }

  /** Commission percent 0–100; null clears. */
  private normalizeCommissionRate(value: number | null | undefined): string | null {
    return this.normalizePercentRate(value, 'hr.employee.commissionRateRange');
  }

  /** Percent 0–100; null clears. */
  private normalizePercentRate(value: number | null | undefined, errorKey: string): string | null {
    if (value == null) {
      return null;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new BadRequestException(errorKey);
    }
    return String(round4(n));
  }

  private normalizeHours(value: number | null | undefined): string | null {
    if (value == null) {
      return null;
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      throw new BadRequestException('hr.attendance.hoursNonNegative');
    }
    return String(Math.round(n * 100) / 100);
  }

  private normalizeOptionalText(value: string | null | undefined, maxLen: number): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException({ message: 'hr.employee.textTooLong', args: { maxLen } });
    }
    return trimmed;
  }

  private toEmployeeDto(row: EmployeeEntity): EmployeeDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      organizationId: row.organizationId,
      userId: row.userId ?? null,
      status: row.status,
      hireDate: row.hireDate ?? null,
      terminationDate: row.terminationDate ?? null,
      phone: row.phone ?? null,
      email: row.email ?? null,
      notes: row.notes ?? null,
      baseSalary: row.baseSalary == null ? null : Number(row.baseSalary),
      pieceRate: row.pieceRate == null ? null : Number(row.pieceRate),
      commissionRate: row.commissionRate == null ? null : Number(row.commissionRate),
      contributionBase: row.contributionBase == null ? null : Number(row.contributionBase),
      siEmployeeRate: row.siEmployeeRate == null ? null : Number(row.siEmployeeRate),
      siEmployerRate: row.siEmployerRate == null ? null : Number(row.siEmployerRate),
      hfEmployeeRate: row.hfEmployeeRate == null ? null : Number(row.hfEmployeeRate),
      hfEmployerRate: row.hfEmployerRate == null ? null : Number(row.hfEmployerRate),
      defaultShiftId: row.defaultShiftId ?? null,
    };
  }

  private async normalizeDefaultShiftId(
    tenantId: string,
    value: string | null | undefined,
  ): Promise<string | null> {
    if (value == null) return null;
    const id = String(value).trim();
    if (!id) return null;
    const shift = await this.workShifts.findOne({ where: { id, tenantId } });
    if (!shift) {
      throw new BadRequestException('hr.shift.notFound');
    }
    return shift.id;
  }

  private toAttendanceDto(row: AttendanceRecordEntity): AttendanceRecordDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      employeeId: row.employeeId,
      workDate: row.workDate,
      status: row.status,
      hours: row.hours == null ? null : Number(row.hours),
      notes: row.notes ?? null,
    };
  }
}
