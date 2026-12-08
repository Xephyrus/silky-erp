import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalRequestEntity } from '@silky/database';
import { ApprovalController } from './approval.controller.js';
import { ApprovalService } from './approval.service.js';
import { ApprovalWriterService } from './approval-writer.service.js';

/**
 * Domains import this module only for ApprovalWriterService.
 * ApprovalService resolves domain facades via ModuleRef at runtime so we do not
 * import Purchase/Sales/Inventory/Manufacturing modules here (ESM cycle).
 */
@Module({
  imports: [TypeOrmModule.forFeature([ApprovalRequestEntity])],
  controllers: [ApprovalController],
  providers: [ApprovalWriterService, ApprovalService],
  exports: [ApprovalWriterService, ApprovalService],
})
export class ApprovalModule {}
