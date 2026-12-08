import type {
  AttendanceStatus,
  EmployeeStatus,
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import type { ListMasterQuery, PageQuery, TenantScoped } from './common.js';

export interface EmployeeDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  organizationId: string;
  userId: string | null;
  status: EmployeeStatus;
  hireDate: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  /** Monthly base salary; null = excluded from payroll. */
  baseSalary: number | null;
}

export interface CreateEmployeeRequest {
  code: string;
  name: string;
  organizationId: string;
  userId?: string | null;
  status?: EmployeeStatus;
  hireDate?: string | null;
  phone?: string;
  email?: string;
  notes?: string;
  baseSalary?: number | null;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateEmployeeRequest {
  code?: string;
  name?: string;
  organizationId?: string;
  userId?: string | null;
  status?: EmployeeStatus;
  hireDate?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  baseSalary?: number | null;
}

export type ListEmployeesQuery = ListMasterQuery;

export interface AttendanceRecordDto extends TenantScoped {
  id: string;
  employeeId: string;
  workDate: string;
  status: AttendanceStatus;
  hours: number | null;
  notes: string | null;
}

export interface CreateAttendanceRecordRequest {
  employeeId: string;
  workDate: string;
  status: AttendanceStatus;
  hours?: number | null;
  notes?: string;
}

/** At least one field required. */
export interface UpdateAttendanceRecordRequest {
  workDate?: string;
  status?: AttendanceStatus;
  hours?: number | null;
  notes?: string | null;
}

export interface ListAttendanceRecordsQuery extends PageQuery {
  employeeId?: string;
  from?: string;
  to?: string;
}

export interface LeaveRequestDto extends TenantScoped {
  id: string;
  number: string;
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: LeaveRequestStatus;
}

export interface CreateLeaveRequestRequest {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateLeaveRequestRequest {
  leaveType?: LeaveType;
  startDate?: string;
  endDate?: string;
  days?: number;
  reason?: string | null;
}

export interface ListLeaveRequestsQuery extends PageQuery {
  employeeId?: string;
  status?: LeaveRequestStatus;
  from?: string;
  to?: string;
}

export interface OvertimeRequestDto extends TenantScoped {
  id: string;
  number: string;
  employeeId: string;
  workDate: string;
  hours: number;
  reason: string | null;
  status: OvertimeRequestStatus;
}

export interface CreateOvertimeRequestRequest {
  employeeId: string;
  workDate: string;
  hours: number;
  reason?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateOvertimeRequestRequest {
  workDate?: string;
  hours?: number;
  reason?: string | null;
}

export interface ListOvertimeRequestsQuery extends PageQuery {
  employeeId?: string;
  status?: OvertimeRequestStatus;
  from?: string;
  to?: string;
}

export interface PayrollLineDto {
  id: string;
  employeeId: string;
  baseSalary: number;
  overtimeHours: number;
  overtimePay: number;
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  grossPay: number;
}

export interface PayrollRunDto extends TenantScoped {
  id: string;
  number: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  postedAt: string | null;
  lines: PayrollLineDto[];
}

export interface CreatePayrollRunRequest {
  year: number;
  month: number;
}

export interface ListPayrollRunsQuery extends PageQuery {
  year?: number;
  month?: number;
  status?: PayrollRunStatus;
}
