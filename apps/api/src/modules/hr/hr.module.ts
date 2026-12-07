import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AttendanceRecordEntity,
  EmployeeEntity,
  OrganizationEntity,
  UserEntity,
} from '@silky/database';
import { HrController } from './hr.controller.js';
import { HrService } from './hr.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmployeeEntity,
      AttendanceRecordEntity,
      OrganizationEntity,
      UserEntity,
    ]),
  ],
  controllers: [HrController],
  providers: [HrService],
  exports: [HrService],
})
export class HrModule {}
