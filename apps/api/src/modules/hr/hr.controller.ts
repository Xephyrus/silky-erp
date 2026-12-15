import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import type {
  AccrueLeaveBalancesRequest,
  AccrueLeaveBalancesResult,
  ApiSuccess,
  AttendanceRecordDto,
  CarryoverLeaveBalancesRequest,
  CarryoverLeaveBalancesResult,
  CreateAttendanceRecordRequest,
  CreateEmployeeRequest,
  CreateLeavePolicyRequest,
  CreateLeaveRequestRequest,
  CreateOvertimeRequestRequest,
  CreatePayrollRunRequest,
  ClearShiftRosterRequest,
  CreatePunchDeviceRequest,
  CreateWorkShiftRequest,
  EmployeeDto,
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  LeaveRequestDto,
  OvertimeRequestDto,
  PageMeta,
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
import { Public } from '../../common/public.decorator.js';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { HrService } from './hr.service.js';

@Controller()
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get('employees')
  @RequirePermissions('employee:read')
  async listEmployees(
    @Query('deletedOnly') deletedOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: EmployeeDto[]; meta: PageMeta }> {
    const result = await this.hrService.listEmployees(
      RequestContext.currentTenantId(),
      {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('employees/:id')
  @RequirePermissions('employee:read')
  async getEmployee(@Param('id') id: string): Promise<ApiSuccess<EmployeeDto>> {
    return {
      data: await this.hrService.getEmployee(RequestContext.currentTenantId(), id),
    };
  }

  @Post('employees')
  @RequirePermissions('employee:create')
  async createEmployee(
    @Body() body: CreateEmployeeRequest,
  ): Promise<ApiSuccess<EmployeeDto>> {
    return {
      data: await this.hrService.createEmployee(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('employees/:id')
  @RequirePermissions('employee:update')
  async updateEmployee(
    @Param('id') id: string,
    @Body() body: UpdateEmployeeRequest,
  ): Promise<ApiSuccess<EmployeeDto>> {
    return {
      data: await this.hrService.updateEmployee(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('employees/:id')
  @RequirePermissions('employee:delete')
  async deleteEmployee(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteEmployee(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('employees/:id/restore')
  @RequirePermissions('employee:update')
  async restoreEmployee(@Param('id') id: string): Promise<ApiSuccess<EmployeeDto>> {
    return {
      data: await this.hrService.restoreEmployee(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('attendance-records')
  @RequirePermissions('attendance_record:read')
  async listAttendanceRecords(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employeeId') employeeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: AttendanceRecordDto[]; meta: PageMeta }> {
    const result = await this.hrService.listAttendanceRecords(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        employeeId: employeeId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('attendance-records')
  @RequirePermissions('attendance_record:create')
  async createAttendanceRecord(
    @Body() body: CreateAttendanceRecordRequest,
  ): Promise<ApiSuccess<AttendanceRecordDto>> {
    return {
      data: await this.hrService.createAttendanceRecord(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('attendance-records/:id')
  @RequirePermissions('attendance_record:update')
  async updateAttendanceRecord(
    @Param('id') id: string,
    @Body() body: UpdateAttendanceRecordRequest,
  ): Promise<ApiSuccess<AttendanceRecordDto>> {
    return {
      data: await this.hrService.updateAttendanceRecord(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('attendance-records/:id')
  @RequirePermissions('attendance_record:delete')
  async deleteAttendanceRecord(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteAttendanceRecord(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('attendance/punches')
  @RequirePermissions('attendance_record:read')
  async listPunchEvents(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employeeId') employeeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PunchEventDto[]; meta: PageMeta }> {
    const result = await this.hrService.listPunchEvents(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        employeeId: employeeId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('attendance/punches/import')
  @RequirePermissions('attendance_record:create')
  async importPunchEvents(
    @Body() body: ImportPunchEventsRequest,
  ): Promise<ApiSuccess<ImportPunchEventsResult>> {
    return {
      data: await this.hrService.importPunchEvents(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Public()
  @Post('attendance/punches/device-ingest')
  async deviceIngestPunchEvents(
    @Headers('x-punch-device-token') deviceToken: string | undefined,
    @Body() body: unknown,
  ): Promise<ApiSuccess<ImportPunchEventsResult>> {
    return {
      data: await this.hrService.deviceIngestPunchEvents(
        deviceToken ?? '',
        body,
      ),
    };
  }

  @Get('punch-devices')
  @RequirePermissions('attendance_record:read')
  async listPunchDevices(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: PunchDeviceDto[]; meta: PageMeta }> {
    const result = await this.hrService.listPunchDevices(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('punch-devices')
  @RequirePermissions('attendance_record:create')
  async createPunchDevice(
    @Body() body: CreatePunchDeviceRequest,
  ): Promise<ApiSuccess<PunchDeviceWithTokenDto>> {
    return {
      data: await this.hrService.createPunchDevice(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('punch-devices/:id')
  @RequirePermissions('attendance_record:update')
  async updatePunchDevice(
    @Param('id') id: string,
    @Body() body: UpdatePunchDeviceRequest,
  ): Promise<ApiSuccess<PunchDeviceDto>> {
    return {
      data: await this.hrService.updatePunchDevice(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('punch-devices/:id')
  @RequirePermissions('attendance_record:delete')
  async deletePunchDevice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deletePunchDevice(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('punch-devices/:id/rotate-token')
  @RequirePermissions('attendance_record:update')
  async rotatePunchDeviceToken(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PunchDeviceWithTokenDto>> {
    return {
      data: await this.hrService.rotatePunchDeviceToken(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('work-shifts')
  @RequirePermissions('attendance_record:read')
  async listWorkShifts(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: WorkShiftDto[]; meta: PageMeta }> {
    const result = await this.hrService.listWorkShifts(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('work-shifts')
  @RequirePermissions('attendance_record:create')
  async createWorkShift(
    @Body() body: CreateWorkShiftRequest,
  ): Promise<ApiSuccess<WorkShiftDto>> {
    return {
      data: await this.hrService.createWorkShift(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('work-shifts/:id')
  @RequirePermissions('attendance_record:update')
  async updateWorkShift(
    @Param('id') id: string,
    @Body() body: UpdateWorkShiftRequest,
  ): Promise<ApiSuccess<WorkShiftDto>> {
    return {
      data: await this.hrService.updateWorkShift(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('work-shifts/:id')
  @RequirePermissions('attendance_record:delete')
  async deleteWorkShift(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteWorkShift(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('attendance/shift-report')
  @RequirePermissions('attendance_record:read')
  async shiftAttendanceReport(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
  ): Promise<ApiSuccess<ShiftAttendanceReportRowDto[]>> {
    return {
      data: await this.hrService.shiftAttendanceReport(
        RequestContext.currentTenantId(),
        {
          from: from ?? '',
          to: to ?? '',
          employeeId: employeeId || undefined,
        },
      ),
    };
  }

  @Get('shift-roster')
  @RequirePermissions('attendance_record:read')
  async listShiftRoster(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
  ): Promise<ApiSuccess<ShiftRosterEntryDto[]>> {
    return {
      data: await this.hrService.listShiftRoster(
        RequestContext.currentTenantId(),
        {
          from: from ?? '',
          to: to ?? '',
          employeeId: employeeId || undefined,
        },
      ),
    };
  }

  @Put('shift-roster')
  @RequirePermissions('attendance_record:update')
  async upsertShiftRoster(
    @Body() body: UpsertShiftRosterRequest,
  ): Promise<ApiSuccess<ShiftRosterEntryDto[]>> {
    return {
      data: await this.hrService.upsertShiftRoster(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('shift-roster/clear')
  @RequirePermissions('attendance_record:delete')
  async clearShiftRoster(
    @Body() body: ClearShiftRosterRequest,
  ): Promise<ApiSuccess<{ deleted: number }>> {
    return {
      data: await this.hrService.clearShiftRoster(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('leave-requests')
  @RequirePermissions('leave_request:read')
  async listLeaveRequests(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: LeaveRequestDto[]; meta: PageMeta }> {
    const result = await this.hrService.listLeaveRequests(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        employeeId: employeeId || undefined,
        status: (status as LeaveRequestStatus | undefined) || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('leave-requests/:id')
  @RequirePermissions('leave_request:read')
  async getLeaveRequest(@Param('id') id: string): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.getLeaveRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('leave-requests')
  @RequirePermissions('leave_request:create')
  async createLeaveRequest(
    @Body() body: CreateLeaveRequestRequest,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.createLeaveRequest(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('leave-requests/:id')
  @RequirePermissions('leave_request:update')
  async updateLeaveRequest(
    @Param('id') id: string,
    @Body() body: UpdateLeaveRequestRequest,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.updateLeaveRequest(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('leave-requests/:id')
  @RequirePermissions('leave_request:delete')
  async deleteLeaveRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteLeaveRequest(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('leave-requests/:id/submit')
  @RequirePermissions('leave_request:update')
  async submitLeaveRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.submitLeaveRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('leave-requests/:id/approve')
  @RequirePermissions('leave_request:update')
  async approveLeaveRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.approveLeaveRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('leave-requests/:id/reject')
  @RequirePermissions('leave_request:update')
  async rejectLeaveRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.rejectLeaveRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('leave-requests/:id/cancel')
  @RequirePermissions('leave_request:update')
  async cancelLeaveRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<LeaveRequestDto>> {
    return {
      data: await this.hrService.cancelLeaveRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('leave-policies')
  @RequirePermissions('leave_policy:read')
  async listLeavePolicies(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: LeavePolicyDto[]; meta: PageMeta }> {
    const result = await this.hrService.listLeavePolicies(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('leave-policies')
  @RequirePermissions('leave_policy:create')
  async createLeavePolicy(
    @Body() body: CreateLeavePolicyRequest,
  ): Promise<ApiSuccess<LeavePolicyDto>> {
    return {
      data: await this.hrService.createLeavePolicy(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('leave-policies/:id')
  @RequirePermissions('leave_policy:update')
  async updateLeavePolicy(
    @Param('id') id: string,
    @Body() body: UpdateLeavePolicyRequest,
  ): Promise<ApiSuccess<LeavePolicyDto>> {
    return {
      data: await this.hrService.updateLeavePolicy(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('leave-policies/:id')
  @RequirePermissions('leave_policy:delete')
  async deleteLeavePolicy(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteLeavePolicy(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('leave-entitlements')
  @RequirePermissions('leave_policy:read')
  async listLeaveEntitlements(
    @Query('employeeId') employeeId?: string,
    @Query('leaveType') leaveType?: string,
  ): Promise<ApiSuccess<LeaveEntitlementDto[]>> {
    return {
      data: await this.hrService.listLeaveEntitlements(
        RequestContext.currentTenantId(),
        {
          employeeId: employeeId || undefined,
          leaveType: (leaveType as LeaveType | undefined) || undefined,
        },
      ),
    };
  }

  @Put('leave-entitlements')
  @RequirePermissions('leave_policy:update')
  async upsertLeaveEntitlement(
    @Body() body: UpsertLeaveEntitlementRequest,
  ): Promise<ApiSuccess<LeaveEntitlementDto>> {
    return {
      data: await this.hrService.upsertLeaveEntitlement(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Delete('leave-entitlements/:id')
  @RequirePermissions('leave_policy:delete')
  async deleteLeaveEntitlement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteLeaveEntitlement(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('leave-balances')
  @RequirePermissions('leave_balance:read')
  async listLeaveBalances(
    @Query('employeeId') employeeId?: string,
    @Query('year') year?: string,
    @Query('leaveType') leaveType?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: LeaveBalanceDto[]; meta: PageMeta }> {
    const result = await this.hrService.listLeaveBalances(
      RequestContext.currentTenantId(),
      {
        employeeId: employeeId || undefined,
        year: year ? Number(year) : undefined,
        leaveType: (leaveType as LeaveType | undefined) || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('leave-balances/accrue')
  @RequirePermissions('leave_balance:update')
  async accrueLeaveBalances(
    @Body() body: AccrueLeaveBalancesRequest,
  ): Promise<ApiSuccess<AccrueLeaveBalancesResult>> {
    return {
      data: await this.hrService.accrueLeaveBalances(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('leave-balances/carryover')
  @RequirePermissions('leave_balance:update')
  async carryoverLeaveBalances(
    @Body() body: CarryoverLeaveBalancesRequest,
  ): Promise<ApiSuccess<CarryoverLeaveBalancesResult>> {
    return {
      data: await this.hrService.carryoverLeaveBalances(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('overtime-requests')
  @RequirePermissions('overtime_request:read')
  async listOvertimeRequests(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: OvertimeRequestDto[]; meta: PageMeta }> {
    const result = await this.hrService.listOvertimeRequests(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        employeeId: employeeId || undefined,
        status: (status as OvertimeRequestStatus | undefined) || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('overtime-requests/:id')
  @RequirePermissions('overtime_request:read')
  async getOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.getOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('overtime-requests')
  @RequirePermissions('overtime_request:create')
  async createOvertimeRequest(
    @Body() body: CreateOvertimeRequestRequest,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.createOvertimeRequest(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('overtime-requests/:id')
  @RequirePermissions('overtime_request:update')
  async updateOvertimeRequest(
    @Param('id') id: string,
    @Body() body: UpdateOvertimeRequestRequest,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.updateOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('overtime-requests/:id')
  @RequirePermissions('overtime_request:delete')
  async deleteOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.hrService.deleteOvertimeRequest(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('overtime-requests/:id/submit')
  @RequirePermissions('overtime_request:update')
  async submitOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.submitOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('overtime-requests/:id/approve')
  @RequirePermissions('overtime_request:update')
  async approveOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.approveOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('overtime-requests/:id/reject')
  @RequirePermissions('overtime_request:update')
  async rejectOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.rejectOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('overtime-requests/:id/cancel')
  @RequirePermissions('overtime_request:update')
  async cancelOvertimeRequest(
    @Param('id') id: string,
  ): Promise<ApiSuccess<OvertimeRequestDto>> {
    return {
      data: await this.hrService.cancelOvertimeRequest(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('payroll-gl-mapping')
  @RequirePermissions('payroll_run:read')
  async getPayrollGlMapping(): Promise<ApiSuccess<PayrollGlMappingDto>> {
    return {
      data: await this.hrService.getPayrollGlMapping(
        RequestContext.currentTenantId(),
      ),
    };
  }

  @Put('payroll-gl-mapping')
  @RequirePermissions('payroll_run:update')
  async updatePayrollGlMapping(
    @Body() body: UpdatePayrollGlMappingRequest,
  ): Promise<ApiSuccess<PayrollGlMappingDto>> {
    return {
      data: await this.hrService.updatePayrollGlMapping(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('payroll-runs')
  @RequirePermissions('payroll_run:read')
  async listPayrollRuns(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
    @Query('status') status?: string,
  ): Promise<{ data: PayrollRunDto[]; meta: PageMeta }> {
    const result = await this.hrService.listPayrollRuns(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        year: year ? Number(year) : undefined,
        month: month ? Number(month) : undefined,
        status: (status as PayrollRunStatus | undefined) || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('payroll-runs/:id')
  @RequirePermissions('payroll_run:read')
  async getPayrollRun(@Param('id') id: string): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.getPayrollRun(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('payroll-runs')
  @RequirePermissions('payroll_run:create')
  async createPayrollRun(
    @Body() body: CreatePayrollRunRequest,
  ): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.createPayrollRun(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('payroll-runs/:id/recalculate')
  @RequirePermissions('payroll_run:update')
  async recalculatePayrollRun(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.recalculatePayrollRun(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('payroll-runs/:id/post')
  @RequirePermissions('payroll_run:update')
  async postPayrollRun(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.postPayrollRun(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('payroll-runs/:id/payout')
  @RequirePermissions('payroll_run:update')
  async payoutPayrollRun(
    @Param('id') id: string,
    @Body() body: PayoutPayrollRunRequest,
  ): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.payoutPayrollRun(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('payroll-runs/:id/cancel')
  @RequirePermissions('payroll_run:update')
  async cancelPayrollRun(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PayrollRunDto>> {
    return {
      data: await this.hrService.cancelPayrollRun(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
