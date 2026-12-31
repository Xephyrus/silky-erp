import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  AccrueLeaveBalancesRequest,
  AccrueLeaveBalancesResult,
  AttendanceRecordDto,
  CarryoverLeaveBalancesRequest,
  CarryoverLeaveBalancesResult,
  CreateAttendanceRecordRequest,
  CreateEmployeeRequest,
  CreateHrHolidayRequest,
  CreateLeavePolicyRequest,
  CreateLeaveRequestRequest,
  CreateOvertimeRequestRequest,
  CreatePayrollRunRequest,
  CreatePunchDeviceRequest,
  ClearShiftRosterRequest,
  CreateWorkShiftRequest,
  EmployeeDto,
  HrHolidayDto,
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  LeaveRequestDto,
  ListAttendanceRecordsQuery,
  ListEmployeesQuery,
  ListLeaveBalancesQuery,
  ListLeaveEntitlementsQuery,
  ListLeaveRequestsQuery,
  ListHrHolidaysQuery,
  ListOvertimeRequestsQuery,
  ListPayrollRunsQuery,
  ListPunchEventsQuery,
  ListShiftAttendanceReportQuery,
  ListShiftRosterQuery,
  OvertimeRequestDto,
  PageMeta,
  Paginated,
  PayoutPayrollRunRequest,
  PayrollGlMappingDto,
  PayrollRunDto,
  PunchDeviceDto,
  PunchDeviceWithTokenDto,
  PunchEventDto,
  ShiftAttendanceReportRowDto,
  ShiftRosterEntryDto,
  UpdateAttendanceRecordRequest,
  UpdatePayrollGlMappingRequest,
  UpdateEmployeeRequest,
  UpdateLeavePolicyRequest,
  UpdateLeaveRequestRequest,
  UpdateOvertimeRequestRequest,
  UpdatePunchDeviceRequest,
  UpdateWorkShiftRequest,
  UpsertLeaveEntitlementRequest,
  UpsertShiftRosterRequest,
  WorkShiftDto,
} from '@silky/contracts';
import { HrEmployeeService } from './employees/hr-employee.service.js';
import { LeaveBalanceService } from './leave/leave-balance.service.js';
import { LeaveRequestService } from './leave/leave-request.service.js';
import { OvertimeRequestService } from './leave/overtime-request.service.js';
import { PayrollGlMappingService } from './payroll/payroll-gl-mapping.service.js';
import { PayrollService } from './payroll/payroll.service.js';
import { PunchDeviceService } from './punch/punch-device.service.js';
import { PunchIngestService } from './punch/punch-ingest.service.js';
import { ShiftRosterService } from './shifts/shift-roster.service.js';
import { WorkShiftService } from './shifts/work-shift.service.js';
import { HrHolidayService } from './shifts/hr-holiday.service.js';

@Injectable()
export class HrService {
  constructor(
    private readonly employees: HrEmployeeService,
    private readonly punches: PunchIngestService,
    private readonly punchDevices: PunchDeviceService,
    private readonly workShifts: WorkShiftService,
    private readonly shiftRoster: ShiftRosterService,
    private readonly holidays: HrHolidayService,
    private readonly leaveRequests: LeaveRequestService,
    private readonly leaveBalances: LeaveBalanceService,
    private readonly overtimeRequests: OvertimeRequestService,
    private readonly payrollGlMappings: PayrollGlMappingService,
    private readonly payroll: PayrollService,
  ) {}

  listEmployees(tenantId: string, query: ListEmployeesQuery = {}): Promise<Paginated<EmployeeDto>> {
    return this.employees.listEmployees(tenantId, query);
  }
  getEmployee(tenantId: string, employeeId: string): Promise<EmployeeDto> {
    return this.employees.getEmployee(tenantId, employeeId);
  }
  createEmployee(tenantId: string, input: CreateEmployeeRequest): Promise<EmployeeDto> {
    return this.employees.createEmployee(tenantId, input);
  }
  updateEmployee(
    tenantId: string,
    employeeId: string,
    input: UpdateEmployeeRequest,
  ): Promise<EmployeeDto> {
    return this.employees.updateEmployee(tenantId, employeeId, input);
  }
  deleteEmployee(tenantId: string, employeeId: string): Promise<void> {
    return this.employees.deleteEmployee(tenantId, employeeId);
  }
  restoreEmployee(tenantId: string, employeeId: string): Promise<EmployeeDto> {
    return this.employees.restoreEmployee(tenantId, employeeId);
  }

  listAttendanceRecords(
    tenantId: string,
    query: ListAttendanceRecordsQuery = {},
  ): Promise<{ items: AttendanceRecordDto[]; meta: PageMeta }> {
    return this.employees.listAttendanceRecords(tenantId, query);
  }
  createAttendanceRecord(
    tenantId: string,
    input: CreateAttendanceRecordRequest,
  ): Promise<AttendanceRecordDto> {
    return this.employees.createAttendanceRecord(tenantId, input);
  }
  updateAttendanceRecord(
    tenantId: string,
    recordId: string,
    input: UpdateAttendanceRecordRequest,
  ): Promise<AttendanceRecordDto> {
    return this.employees.updateAttendanceRecord(tenantId, recordId, input);
  }
  deleteAttendanceRecord(tenantId: string, recordId: string): Promise<void> {
    return this.employees.deleteAttendanceRecord(tenantId, recordId);
  }

  listPunchEvents(
    tenantId: string,
    query: ListPunchEventsQuery = {},
  ): Promise<{ items: PunchEventDto[]; meta: PageMeta }> {
    return this.punches.listPunchEvents(tenantId, query);
  }

  importPunchEvents(
    tenantId: string,
    input: ImportPunchEventsRequest,
  ): Promise<ImportPunchEventsResult> {
    return this.punches.importPunchEvents(tenantId, input);
  }

  deviceIngestPunchEvents(plainToken: string, body: unknown): Promise<ImportPunchEventsResult> {
    return this.punches.deviceIngest(plainToken, body);
  }

  listPunchDevices(tenantId: string, query?: Parameters<PunchDeviceService['list']>[1]) {
    return this.punchDevices.list(tenantId, query);
  }
  createPunchDevice(
    tenantId: string,
    input: CreatePunchDeviceRequest,
  ): Promise<PunchDeviceWithTokenDto> {
    return this.punchDevices.create(tenantId, input);
  }
  updatePunchDevice(
    tenantId: string,
    id: string,
    input: UpdatePunchDeviceRequest,
  ): Promise<PunchDeviceDto> {
    return this.punchDevices.update(tenantId, id, input);
  }
  deletePunchDevice(tenantId: string, id: string): Promise<void> {
    return this.punchDevices.delete(tenantId, id);
  }
  rotatePunchDeviceToken(tenantId: string, id: string): Promise<PunchDeviceWithTokenDto> {
    return this.punchDevices.rotateToken(tenantId, id);
  }

  listWorkShifts(tenantId: string, query?: Parameters<WorkShiftService['list']>[1]) {
    return this.workShifts.list(tenantId, query);
  }
  createWorkShift(tenantId: string, input: CreateWorkShiftRequest): Promise<WorkShiftDto> {
    return this.workShifts.create(tenantId, input);
  }
  updateWorkShift(
    tenantId: string,
    id: string,
    input: UpdateWorkShiftRequest,
  ): Promise<WorkShiftDto> {
    return this.workShifts.update(tenantId, id, input);
  }
  deleteWorkShift(tenantId: string, id: string): Promise<void> {
    return this.workShifts.delete(tenantId, id);
  }
  listHolidays(tenantId: string, query: ListHrHolidaysQuery = {}): Promise<HrHolidayDto[]> {
    return this.holidays.list(tenantId, query);
  }
  createHoliday(tenantId: string, input: CreateHrHolidayRequest): Promise<HrHolidayDto> {
    return this.holidays.create(tenantId, input);
  }
  deleteHoliday(tenantId: string, id: string): Promise<void> {
    return this.holidays.delete(tenantId, id);
  }
  shiftAttendanceReport(
    tenantId: string,
    query: ListShiftAttendanceReportQuery,
  ): Promise<ShiftAttendanceReportRowDto[]> {
    return this.workShifts.shiftReport(tenantId, query);
  }

  listShiftRoster(tenantId: string, query: ListShiftRosterQuery): Promise<ShiftRosterEntryDto[]> {
    return this.shiftRoster.list(tenantId, query);
  }
  upsertShiftRoster(
    tenantId: string,
    input: UpsertShiftRosterRequest,
  ): Promise<ShiftRosterEntryDto[]> {
    return this.shiftRoster.upsert(tenantId, input);
  }
  clearShiftRoster(tenantId: string, input: ClearShiftRosterRequest): Promise<{ deleted: number }> {
    return this.shiftRoster.clear(tenantId, input);
  }

  listLeaveRequests(
    tenantId: string,
    query: ListLeaveRequestsQuery = {},
  ): ReturnType<LeaveRequestService['list']> {
    return this.leaveRequests.list(tenantId, query);
  }
  getLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.get(tenantId, id);
  }
  createLeaveRequest(tenantId: string, input: CreateLeaveRequestRequest): Promise<LeaveRequestDto> {
    return this.leaveRequests.create(tenantId, input);
  }
  updateLeaveRequest(
    tenantId: string,
    id: string,
    input: UpdateLeaveRequestRequest,
  ): Promise<LeaveRequestDto> {
    return this.leaveRequests.update(tenantId, id, input);
  }
  deleteLeaveRequest(tenantId: string, id: string): Promise<void> {
    return this.leaveRequests.delete(tenantId, id);
  }
  submitLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.submit(tenantId, id);
  }
  approveLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.approve(tenantId, id);
  }
  rejectLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.reject(tenantId, id);
  }
  cancelLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.cancel(tenantId, id);
  }
  applyApprovedLeaveRequest(tenantId: string, id: string, manager: EntityManager): Promise<void> {
    return this.leaveRequests.applyApprovedLeaveRequest(tenantId, id, manager);
  }
  revertLeaveRequestApproval(tenantId: string, id: string, manager: EntityManager): Promise<void> {
    return this.leaveRequests.revertLeaveRequestApproval(tenantId, id, manager);
  }

  listLeavePolicies(tenantId: string, query?: Parameters<LeaveBalanceService['listPolicies']>[1]) {
    return this.leaveBalances.listPolicies(tenantId, query);
  }
  createLeavePolicy(tenantId: string, input: CreateLeavePolicyRequest): Promise<LeavePolicyDto> {
    return this.leaveBalances.createPolicy(tenantId, input);
  }
  updateLeavePolicy(
    tenantId: string,
    id: string,
    input: UpdateLeavePolicyRequest,
  ): Promise<LeavePolicyDto> {
    return this.leaveBalances.updatePolicy(tenantId, id, input);
  }
  deleteLeavePolicy(tenantId: string, id: string): Promise<void> {
    return this.leaveBalances.deletePolicy(tenantId, id);
  }

  listLeaveEntitlements(
    tenantId: string,
    query: ListLeaveEntitlementsQuery = {},
  ): Promise<LeaveEntitlementDto[]> {
    return this.leaveBalances.listEntitlements(tenantId, query);
  }
  upsertLeaveEntitlement(
    tenantId: string,
    input: UpsertLeaveEntitlementRequest,
  ): Promise<LeaveEntitlementDto> {
    return this.leaveBalances.upsertEntitlement(tenantId, input);
  }
  deleteLeaveEntitlement(tenantId: string, id: string): Promise<void> {
    return this.leaveBalances.deleteEntitlement(tenantId, id);
  }

  listLeaveBalances(
    tenantId: string,
    query: ListLeaveBalancesQuery = {},
  ): Promise<Paginated<LeaveBalanceDto>> {
    return this.leaveBalances.listBalances(tenantId, query);
  }
  accrueLeaveBalances(
    tenantId: string,
    input: AccrueLeaveBalancesRequest,
  ): Promise<AccrueLeaveBalancesResult> {
    return this.leaveBalances.accrue(tenantId, input);
  }
  carryoverLeaveBalances(
    tenantId: string,
    input: CarryoverLeaveBalancesRequest,
  ): Promise<CarryoverLeaveBalancesResult> {
    return this.leaveBalances.carryover(tenantId, input);
  }

  listOvertimeRequests(
    tenantId: string,
    query: ListOvertimeRequestsQuery = {},
  ): ReturnType<OvertimeRequestService['list']> {
    return this.overtimeRequests.list(tenantId, query);
  }
  getOvertimeRequest(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.get(tenantId, id);
  }
  createOvertimeRequest(
    tenantId: string,
    input: CreateOvertimeRequestRequest,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.create(tenantId, input);
  }
  updateOvertimeRequest(
    tenantId: string,
    id: string,
    input: UpdateOvertimeRequestRequest,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.update(tenantId, id, input);
  }
  deleteOvertimeRequest(tenantId: string, id: string): Promise<void> {
    return this.overtimeRequests.delete(tenantId, id);
  }
  submitOvertimeRequest(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.submit(tenantId, id);
  }
  approveOvertimeRequest(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.approve(tenantId, id);
  }
  rejectOvertimeRequest(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.reject(tenantId, id);
  }
  cancelOvertimeRequest(tenantId: string, id: string): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.cancel(tenantId, id);
  }
  applyApprovedOvertimeRequest(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    return this.overtimeRequests.applyApprovedOvertimeRequest(tenantId, id, manager);
  }
  revertOvertimeRequestApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    return this.overtimeRequests.revertOvertimeRequestApproval(tenantId, id, manager);
  }

  getPayrollGlMapping(tenantId: string): Promise<PayrollGlMappingDto> {
    return this.payrollGlMappings.getMapping(tenantId);
  }
  updatePayrollGlMapping(
    tenantId: string,
    input: UpdatePayrollGlMappingRequest,
  ): Promise<PayrollGlMappingDto> {
    return this.payrollGlMappings.updateMapping(tenantId, input);
  }

  listPayrollRuns(
    tenantId: string,
    query: ListPayrollRunsQuery = {},
  ): ReturnType<PayrollService['list']> {
    return this.payroll.list(tenantId, query);
  }
  getPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.get(tenantId, id);
  }
  createPayrollRun(tenantId: string, input: CreatePayrollRunRequest): Promise<PayrollRunDto> {
    return this.payroll.create(tenantId, input);
  }
  recalculatePayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.recalculate(tenantId, id);
  }
  postPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.post(tenantId, id);
  }
  payoutPayrollRun(
    tenantId: string,
    id: string,
    input: PayoutPayrollRunRequest = {},
  ): Promise<PayrollRunDto> {
    return this.payroll.payout(tenantId, id, input);
  }
  reversePayrollPayout(tenantId: string, id: string, seq: number): Promise<PayrollRunDto> {
    return this.payroll.reversePayout(tenantId, id, seq);
  }
  unpostPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.unpost(tenantId, id);
  }
  cancelPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.cancel(tenantId, id);
  }
}
