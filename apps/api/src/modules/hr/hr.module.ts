import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AttendanceRecordEntity,
  BankAccountEntity,
  EmployeeEntity,
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeavePolicyEntity,
  LeaveRequestEntity,
  OrganizationEntity,
  OvertimeRequestEntity,
  PayrollGlMappingEntity,
  PayrollLineEntity,
  PayrollRunEntity,
  PunchDeviceEntity,
  PunchEventEntity,
  UserEntity,
  WorkOrderOperationEntity,
  WorkShiftEntity,
  ShiftRosterEntryEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { HrController } from './hr.controller.js';
import { HrEmployeeService } from './hr-employee.service.js';
import { HrService } from './hr.service.js';
import { LeaveBalanceService } from './leave-balance.service.js';
import { LeaveRequestService } from './leave-request.service.js';
import { OvertimeRequestService } from './overtime-request.service.js';
import { PayrollGlMappingService } from './payroll-gl-mapping.service.js';
import { PayrollService } from './payroll.service.js';
import { PunchDeviceService } from './punch-device.service.js';
import { PunchIngestService } from './punch-ingest.service.js';
import { ShiftRosterService } from './shift-roster.service.js';
import { WorkShiftService } from './work-shift.service.js';

@Module({
  imports: [
    FinanceModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      EmployeeEntity,
      AttendanceRecordEntity,
      PunchEventEntity,
      PunchDeviceEntity,
      WorkShiftEntity,
      ShiftRosterEntryEntity,
      LeaveRequestEntity,
      LeavePolicyEntity,
      LeaveEntitlementEntity,
      LeaveBalanceEntity,
      OvertimeRequestEntity,
      PayrollRunEntity,
      PayrollLineEntity,
      PayrollGlMappingEntity,
      OrganizationEntity,
      UserEntity,
      WorkOrderOperationEntity,
      BankAccountEntity,
    ]),
  ],
  controllers: [HrController],
  providers: [
    HrEmployeeService,
    PunchDeviceService,
    PunchIngestService,
    ShiftRosterService,
    WorkShiftService,
    LeaveBalanceService,
    LeaveRequestService,
    OvertimeRequestService,
    PayrollGlMappingService,
    PayrollService,
    HrService,
  ],
  exports: [HrService],
})
export class HrModule {}
