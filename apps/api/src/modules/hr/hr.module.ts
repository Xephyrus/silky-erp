import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AttendanceRecordEntity,
  EmployeeEntity,
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeavePolicyEntity,
  LeaveRequestEntity,
  OrganizationEntity,
  OvertimeRequestEntity,
  PayrollLineEntity,
  PayrollRunEntity,
  UserEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { HrController } from './hr.controller.js';
import { HrEmployeeService } from './hr-employee.service.js';
import { HrService } from './hr.service.js';
import { LeaveBalanceService } from './leave-balance.service.js';
import { LeaveRequestService } from './leave-request.service.js';
import { OvertimeRequestService } from './overtime-request.service.js';
import { PayrollService } from './payroll.service.js';

@Module({
  imports: [
    FinanceModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      EmployeeEntity,
      AttendanceRecordEntity,
      LeaveRequestEntity,
      LeavePolicyEntity,
      LeaveEntitlementEntity,
      LeaveBalanceEntity,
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
    LeaveBalanceService,
    LeaveRequestService,
    OvertimeRequestService,
    PayrollService,
    HrService,
  ],
  exports: [HrService],
})
export class HrModule {}
