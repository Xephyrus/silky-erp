import { Controller, Get } from '@nestjs/common';
import type { ApiSuccess, DashboardSummaryDto } from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { DashboardService } from './dashboard.service.js';

@Controller()
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('dashboard/summary')
  @RequirePermissions(
    'purchase_order:read',
    'sales_order:read',
    'stock:read',
    'sales_invoice:read',
  )
  async getSummary(): Promise<ApiSuccess<DashboardSummaryDto>> {
    return {
      data: await this.dashboardService.getSummary(RequestContext.currentTenantId()),
    };
  }
}
