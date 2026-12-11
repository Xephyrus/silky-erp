import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LeaveRequestStatus,
  LeaveType,
  MAX_PAGE_SIZE,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import type {
  CreatePayrollRunRequest,
  ListPayrollRunsQuery,
  PageMeta,
  PayoutPayrollRunRequest,
  PayrollLineDto,
  PayrollRunDto,
} from '@silky/contracts';
import {
  EmployeeEntity,
  LeaveRequestEntity,
  OvertimeRequestEntity,
  PayrollLineEntity,
  PayrollRunEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../common/db-error.util.js';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import {
  requireIsoDate,
  toIsoDateOnly,
} from '../finance/accounting-period.service.js';
import { GlService } from '../finance/gl.service.js';
import { round4 } from './hr-date.util.js';
import {
  grossPay,
  isPayrollEligible,
  overtimePay,
  prorateBaseSalaryForMonth,
  unpaidLeaveDeduction,
} from './payroll-math.util.js';

function payrollPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

@Injectable()
export class PayrollService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    @InjectRepository(PayrollRunEntity)
    private readonly payrollRuns: Repository<PayrollRunEntity>,
    @InjectRepository(PayrollLineEntity)
    private readonly payrollLines: Repository<PayrollLineEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(LeaveRequestEntity)
    private readonly leaveRequests: Repository<LeaveRequestEntity>,
    @InjectRepository(OvertimeRequestEntity)
    private readonly overtimeRequests: Repository<OvertimeRequestEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListPayrollRunsQuery = {},
  ): Promise<{ items: PayrollRunDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.payrollRuns
      .createQueryBuilder('pr')
      .where('pr.tenantId = :tenantId', { tenantId });
    if (query.year != null) {
      qb.andWhere('pr.year = :year', { year: Number(query.year) });
    }
    if (query.month != null) {
      qb.andWhere('pr.month = :month', { month: Number(query.month) });
    }
    if (query.status) {
      if (!Object.values(PayrollRunStatus).includes(query.status)) {
        throw new BadRequestException({ message: 'hr.payroll.invalidStatus', args: { status: query.status } });
      }
      qb.andWhere('pr.status = :status', { status: query.status });
    }
    qb.orderBy('pr.year', 'DESC')
      .addOrderBy('pr.month', 'DESC')
      .addOrderBy('pr.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    const items = await Promise.all(
      rows.map((row) => this.toDto(row, this.payrollLines)),
    );
    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async get(tenantId: string, id: string): Promise<PayrollRunDto> {
    const row = await this.payrollRuns.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.payroll.notFound');
    return this.toDto(row, this.payrollLines);
  }

  async create(
    tenantId: string,
    input: CreatePayrollRunRequest,
  ): Promise<PayrollRunDto> {
    const year = this.requireYear(input.year);
    const month = this.requireMonth(input.month);

    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const existing = await runs.findOne({
        where: {
          tenantId,
          year,
          month,
          status: Not(PayrollRunStatus.CANCELLED),
        },
      });
      if (existing) {
        throw new BadRequestException({
          message: 'hr.payroll.activeExists',
          args: { year, month: String(month).padStart(2, '0') },
        });
      }

      const periodKey = payrollPeriodKey(year, month);
      let run: PayrollRunEntity;
      try {
        run = await runs.save(
          runs.create({
            tenantId,
            number: nextDocumentNumber('PR'),
            year,
            month,
            activePeriodKey: periodKey,
            status: PayrollRunStatus.DRAFT,
            postedAt: null,
            paidAt: null,
            payoutNotes: null,
          }),
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictException({
            message: 'hr.payroll.activeExistsPeriod',
            args: { period: periodKey },
          });
        }
        throw err;
      }
      await this.buildLines(tenantId, run, manager);
      return this.toDto(run, linesRepo);
    });
  }

  async recalculate(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException('hr.payroll.onlyDraftRecalculate');
      }
      await linesRepo.delete({ payrollRunId: run.id, tenantId });
      await this.buildLines(tenantId, run, manager);
      return this.toDto(run, linesRepo);
    });
  }

  async post(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotPost',
          args: { status: run.status },
        });
      }
      const lines = await linesRepo.find({
        where: { payrollRunId: run.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('hr.payroll.noLines');
      }
      const grossPay = round4(
        lines.reduce((sum, line) => sum + Number(line.grossPay), 0),
      );
      await this.glService.postPayrollRunAccrual(
        tenantId,
        {
          id: run.id,
          number: run.number,
          year: run.year,
          month: run.month,
          grossPay,
        },
        manager,
      );
      run.status = PayrollRunStatus.POSTED;
      run.postedAt = new Date();
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, lines);
    });
  }

  async cancel(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException('hr.payroll.onlyDraftCancel');
      }
      run.status = PayrollRunStatus.CANCELLED;
      run.activePeriodKey = null;
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo);
    });
  }

  async payout(
    tenantId: string,
    id: string,
    input: PayoutPayrollRunRequest = {},
  ): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status === PayrollRunStatus.PAID) {
        throw new BadRequestException('hr.payroll.alreadyPaid');
      }
      if (run.status !== PayrollRunStatus.POSTED) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotPayout',
          args: { status: run.status },
        });
      }
      const lines = await linesRepo.find({
        where: { payrollRunId: run.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('hr.payroll.noLines');
      }
      const grossPay = round4(
        lines.reduce((sum, line) => sum + Number(line.grossPay), 0),
      );
      const entryDate =
        input.entryDate != null && String(input.entryDate).trim() !== ''
          ? requireIsoDate(input.entryDate, 'entryDate')
          : toIsoDateOnly(new Date());
      await this.glService.postPayrollRunPayout(
        tenantId,
        {
          id: run.id,
          number: run.number,
          grossPay,
          entryDate,
        },
        manager,
      );
      run.status = PayrollRunStatus.PAID;
      run.paidAt = new Date();
      const notes =
        input.notes == null ? null : String(input.notes).trim() || null;
      if (notes && notes.length > 500) {
        throw new BadRequestException('hr.payroll.notesTooLong');
      }
      run.payoutNotes = notes;
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, lines);
    });
  }

  private async buildLines(
    tenantId: string,
    run: PayrollRunEntity,
    manager: EntityManager,
  ): Promise<void> {
    const employees = manager.getRepository(EmployeeEntity);
    const leaves = manager.getRepository(LeaveRequestEntity);
    const overtime = manager.getRepository(OvertimeRequestEntity);
    const linesRepo = manager.getRepository(PayrollLineEntity);

    const staff = await employees.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });

    const monthPrefix = `${run.year}-${String(run.month).padStart(2, '0')}`;
    const monthStart = `${monthPrefix}-01`;
    const monthEnd = this.lastDayOfMonth(run.year, run.month);

    const eligible = staff.filter((row) => {
      if (row.baseSalary == null || Number(row.baseSalary) <= 0) {
        return false;
      }
      return isPayrollEligible({
        status: row.status,
        hireDate: row.hireDate ?? null,
        terminationDate: row.terminationDate ?? null,
        monthStart,
        monthEnd,
      });
    });
    if (eligible.length === 0) {
      throw new BadRequestException('hr.payroll.noEligibleEmployees');
    }

    const approvedLeaves = await leaves.find({
      where: {
        tenantId,
        leaveType: LeaveType.UNPAID,
        status: LeaveRequestStatus.APPROVED,
      },
    });
    const approvedOt = await overtime.find({
      where: {
        tenantId,
        status: OvertimeRequestStatus.APPROVED,
      },
    });

    const created: PayrollLineEntity[] = [];
    for (const emp of eligible) {
      const fullBase = Number(emp.baseSalary);
      const proratedBase = prorateBaseSalaryForMonth({
        baseSalary: fullBase,
        hireDate: emp.hireDate ?? null,
        terminationDate: emp.terminationDate ?? null,
        year: run.year,
        month: run.month,
      });
      const otHours = round4(
        approvedOt
          .filter(
            (row) =>
              row.employeeId === emp.id &&
              row.workDate >= monthStart &&
              row.workDate <= monthEnd,
          )
          .reduce((sum, row) => sum + Number(row.hours), 0),
      );
      const unpaidDays = round4(
        approvedLeaves
          .filter(
            (row) =>
              row.employeeId === emp.id &&
              row.startDate >= monthStart &&
              row.endDate <= monthEnd,
          )
          .reduce((sum, row) => sum + Number(row.days), 0),
      );
      // OT / unpaid leave rates use full monthly base; line stores prorated snapshot.
      const otPay = overtimePay(fullBase, otHours);
      const leaveDeduction = unpaidLeaveDeduction(fullBase, unpaidDays);
      const gross = grossPay(proratedBase, otPay, leaveDeduction);
      created.push(
        linesRepo.create({
          tenantId,
          payrollRunId: run.id,
          employeeId: emp.id,
          baseSalary: String(round4(proratedBase)),
          overtimeHours: String(otHours),
          overtimePay: String(otPay),
          unpaidLeaveDays: String(unpaidDays),
          unpaidLeaveDeduction: String(leaveDeduction),
          grossPay: String(gross),
        }),
      );
    }
    await linesRepo.save(created);
  }

  private lastDayOfMonth(year: number, month: number): string {
    const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  private requireYear(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) {
      throw new BadRequestException('hr.payroll.yearRange');
    }
    return n;
  }

  private requireMonth(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 12) {
      throw new BadRequestException('hr.payroll.monthRange');
    }
    return n;
  }

  private async toDto(
    row: PayrollRunEntity,
    linesRepo: Repository<PayrollLineEntity>,
    lines?: PayrollLineEntity[],
  ): Promise<PayrollRunDto> {
    const resolved =
      lines ??
      (await linesRepo.find({
        where: { payrollRunId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      year: row.year,
      month: row.month,
      status: row.status,
      postedAt: row.postedAt ? row.postedAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      payoutNotes: row.payoutNotes ?? null,
      lines: resolved.map((line) => this.toLineDto(line)),
    };
  }

  private toLineDto(line: PayrollLineEntity): PayrollLineDto {
    return {
      id: line.id,
      employeeId: line.employeeId,
      baseSalary: Number(line.baseSalary),
      overtimeHours: Number(line.overtimeHours),
      overtimePay: Number(line.overtimePay),
      unpaidLeaveDays: Number(line.unpaidLeaveDays),
      unpaidLeaveDeduction: Number(line.unpaidLeaveDeduction),
      grossPay: Number(line.grossPay),
    };
  }
}
