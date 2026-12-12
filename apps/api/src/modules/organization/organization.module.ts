import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  OrganizationEntity,
  GlJournalEntity,
  PurchaseDebitNoteEntity,
  PurchaseInvoiceEntity,
  SalesCreditNoteEntity,
  SalesInvoiceEntity,
  TenantEntity,
  UserEntity,
} from '@silky/database';
import { OrganizationController } from './organization.controller.js';
import { OrganizationService } from './organization.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantEntity,
      OrganizationEntity,
      UserEntity,
      GlJournalEntity,
      SalesInvoiceEntity,
      PurchaseInvoiceEntity,
      SalesCreditNoteEntity,
      PurchaseDebitNoteEntity,
    ]),
  ],
  controllers: [OrganizationController],
  providers: [OrganizationService],
  exports: [OrganizationService],
})
export class OrganizationModule {}
