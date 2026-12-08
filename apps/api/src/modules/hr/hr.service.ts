import { Injectable } from '@nestjs/common';
import type {
  AttendanceRecordDto,
  CreateAttendanceRecordRequest,
  CreateEmployeeRequest,
  CreateLeaveRequestRequest,
  CreateOvertimeRequestRequest,
  CreatePayrollRunRequest,
  EmployeeDto,
  LeaveRequestDto,
  ListAttendanceRecordsQuery,
  ListEmployeesQuery,
  ListLeaveRequestsQuery,
  ListOvertimeRequestsQuery,
  ListPayrollRunsQuery,
  OvertimeRequestDto,
  PageMeta,
  PayrollRunDto,
  UpdateAttendanceRecordRequest,
  UpdateEmployeeRequest,
  UpdateLeaveRequestRequest,
  UpdateOvertimeRequestRequest,
} from '@silky/contracts';
import { HrEmployeeService } from './hr-employee.service.js';
import { LeaveRequestService } from './leave-request.service.js';
import { OvertimeRequestService } from './overtime-request.service.js';
import { PayrollService } from './payroll.service.js';

@Injectable()
export class HrService {
  constructor(
    private readonly employees: HrEmployeeService,
    private readonly leaveRequests: LeaveRequestService,
    private readonly overtimeRequests: OvertimeRequestService,
    private readonly payroll: PayrollService,
  ) {}

  listEmployees(
    tenantId: string,
    query: ListEmployeesQuery = {},
  ): Promise<EmployeeDto[]> {
    return this.employees.listEmployees(tenantId, query);
  }
  getEmployee(tenantId: string, employeeId: string): Promise<EmployeeDto> {
    return this.employees.getEmployee(tenantId, employeeId);
  }
  createEmployee(
    tenantId: string,
    input: CreateEmployeeRequest,
  ): Promise<EmployeeDto> {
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

  listLeaveRequests(
    tenantId: string,
    query: ListLeaveRequestsQuery = {},
  ): ReturnType<LeaveRequestService['list']> {
    return this.leaveRequests.list(tenantId, query);
  }
  getLeaveRequest(tenantId: string, id: string): Promise<LeaveRequestDto> {
    return this.leaveRequests.get(tenantId, id);
  }
  createLeaveRequest(
    tenantId: string,
    input: CreateLeaveRequestRequest,
  ): Promise<LeaveRequestDto> {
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
  submitOvertimeRequest(
    tenantId: string,
    id: string,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.submit(tenantId, id);
  }
  approveOvertimeRequest(
    tenantId: string,
    id: string,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.approve(tenantId, id);
  }
  rejectOvertimeRequest(
    tenantId: string,
    id: string,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.reject(tenantId, id);
  }
  cancelOvertimeRequest(
    tenantId: string,
    id: string,
  ): Promise<OvertimeRequestDto> {
    return this.overtimeRequests.cancel(tenantId, id);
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
  createPayrollRun(
    tenantId: string,
    input: CreatePayrollRunRequest,
  ): Promise<PayrollRunDto> {
    return this.payroll.create(tenantId, input);
  }
  recalculatePayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.recalculate(tenantId, id);
  }
  postPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.post(tenantId, id);
  }
  cancelPayrollRun(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.payroll.cancel(tenantId, id);
  }
}
