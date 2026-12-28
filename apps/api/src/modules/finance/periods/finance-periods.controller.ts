import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type { AccountingPeriodStatus } from '@silky/common';
import type {
  AccountingPeriodDto,
  ApiSuccess,
  EnsureAccountingPeriodsYearRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../../common/permissions.decorator.js';
import { RequestContext } from '../../../common/request-context.js';
import { AccountingPeriodService } from './accounting-period.service.js';

@Controller()
export class FinancePeriodsController {
  constructor(private readonly accountingPeriods: AccountingPeriodService) {}

  @Get('accounting-periods')
  @RequirePermissions('accounting_period:read')
  async listAccountingPeriods(
    @Query('year') year?: string,
    @Query('status') status?: string,
  ): Promise<ApiSuccess<AccountingPeriodDto[]>> {
    return {
      data: await this.accountingPeriods.list(RequestContext.currentTenantId(), {
        year: year ? Number(year) : undefined,
        status: (status as AccountingPeriodStatus) || undefined,
      }),
    };
  }

  @Post('accounting-periods/ensure-year')
  @RequirePermissions('accounting_period:create')
  async ensureAccountingPeriodsYear(
    @Body() body: EnsureAccountingPeriodsYearRequest,
  ): Promise<ApiSuccess<AccountingPeriodDto[]>> {
    return {
      data: await this.accountingPeriods.ensureYear(
        RequestContext.currentTenantId(),
        body.year,
      ),
    };
  }

  @Post('accounting-periods/:id/close')
  @RequirePermissions('accounting_period:update')
  async closeAccountingPeriod(
    @Param('id') id: string,
  ): Promise<ApiSuccess<AccountingPeriodDto>> {
    return {
      data: await this.accountingPeriods.close(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('accounting-periods/:id/reopen')
  @RequirePermissions('accounting_period:update')
  async reopenAccountingPeriod(
    @Param('id') id: string,
  ): Promise<ApiSuccess<AccountingPeriodDto>> {
    return {
      data: await this.accountingPeriods.reopen(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
