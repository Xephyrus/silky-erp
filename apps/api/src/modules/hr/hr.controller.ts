import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  ApiSuccess,
  AttendanceRecordDto,
  CreateAttendanceRecordRequest,
  CreateEmployeeRequest,
  EmployeeDto,
  PageMeta,
  UpdateAttendanceRecordRequest,
  UpdateEmployeeRequest,
} from '@silky/contracts';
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
  ): Promise<ApiSuccess<EmployeeDto[]>> {
    return {
      data: await this.hrService.listEmployees(RequestContext.currentTenantId(), {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      }),
    };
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
}
