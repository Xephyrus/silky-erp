import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AttendanceRecordEntity,
  EmployeeEntity,
  LeaveRequestEntity,
  OrganizationEntity,
  OvertimeRequestEntity,
  PayrollLineEntity,
  PayrollRunEntity,
  UserEntity,
} from '@silky/database';
import { HrController } from './hr.controller.js';
import { HrEmployeeService } from './hr-employee.service.js';
import { HrService } from './hr.service.js';
import { LeaveRequestService } from './leave-request.service.js';
import { OvertimeRequestService } from './overtime-request.service.js';
import { PayrollService } from './payroll.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmployeeEntity,
      AttendanceRecordEntity,
      LeaveRequestEntity,
      OvertimeRequestEntity,
      PayrollRunEntity,
      PayrollLineEntity,
      OrganizationEntity,
      UserEntity,
    ]),
  ],
  controllers: [HrController],
  providers: [
    HrEmployeeService,
    LeaveRequestService,
    OvertimeRequestService,
    PayrollService,
    HrService,
  ],
  exports: [HrService],
})
export class HrModule {}
