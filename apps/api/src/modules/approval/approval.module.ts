import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApprovalDecisionEntity,
  ApprovalFlowEntity,
  ApprovalFlowStepEntity,
  ApprovalRequestEntity,
  RoleEntity,
  UserEntity,
} from '@silky/database';
import { ApprovalController } from './approval.controller.js';
import { ApprovalFlowService } from './approval-flow.service.js';
import { ApprovalService } from './approval.service.js';
import { ApprovalWriterService } from './approval-writer.service.js';

/**
 * Domains import this module for ApprovalWriterService (and optionally ApprovalService
 * for thin domain approve wrappers). ApprovalService resolves domain facades via
 * ModuleRef at runtime so we do not import Purchase/Sales/Inventory/Manufacturing/HR/Finance
 * modules here (ESM cycle).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ApprovalRequestEntity,
      ApprovalDecisionEntity,
      ApprovalFlowEntity,
      ApprovalFlowStepEntity,
      RoleEntity,
      UserEntity,
    ]),
  ],
  controllers: [ApprovalController],
  providers: [ApprovalWriterService, ApprovalService, ApprovalFlowService],
  exports: [ApprovalWriterService, ApprovalService, ApprovalFlowService],
})
export class ApprovalModule {}
