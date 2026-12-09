import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApprovalFlowEntity,
  ApprovalFlowStepEntity,
  ApprovalRequestEntity,
  RoleEntity,
} from '@silky/database';
import { ApprovalController } from './approval.controller.js';
import { ApprovalFlowService } from './approval-flow.service.js';
import { ApprovalService } from './approval.service.js';
import { ApprovalWriterService } from './approval-writer.service.js';

/**
 * Domains import this module for ApprovalWriterService (and optionally ApprovalService
 * for thin domain approve wrappers). ApprovalService resolves domain facades via
 * ModuleRef at runtime so we do not import Purchase/Sales/Inventory/Manufacturing/HR
 * modules here (ESM cycle).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ApprovalRequestEntity,
      ApprovalFlowEntity,
      ApprovalFlowStepEntity,
      RoleEntity,
    ]),
  ],
  controllers: [ApprovalController],
  providers: [ApprovalWriterService, ApprovalService, ApprovalFlowService],
  exports: [ApprovalWriterService, ApprovalService, ApprovalFlowService],
})
export class ApprovalModule {}
