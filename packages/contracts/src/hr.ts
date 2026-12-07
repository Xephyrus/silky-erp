import type { AttendanceStatus, EmployeeStatus } from '@silky/common';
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
