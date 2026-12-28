import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { GlJournalStatus } from '@silky/common';
import type {
  ApiSuccess,
  CashFlowAccountMappingDto,
  CashFlowStatementDto,
  CreateCashFlowAccountMappingRequest,
  CreateGlAccountRequest,
  CreateGlJournalRequest,
  CreateTaxRateRequest,
  FxExposureDto,
  FxRevaluationRequest,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  MonthEndPlCloseRequest,
  PageMeta,
  ReverseGlJournalRequest,
  TaxRateDto,
  UpdateCashFlowAccountMappingRequest,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdateTaxRateRequest,
  YearEndPlCloseRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../../common/permissions.decorator.js';
import { RequestContext } from '../../../common/request-context.js';
import { GlService } from './gl.service.js';

@Controller()
export class FinanceGlController {
  constructor(private readonly glService: GlService) {}

  @Get('tax-rates')
  @RequirePermissions('tax_rate:read')
  async listTaxRates(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: TaxRateDto[]; meta: PageMeta }> {
    const result = await this.glService.listTaxRates(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('tax-rates')
  @RequirePermissions('tax_rate:create')
  async createTaxRate(
    @Body() body: CreateTaxRateRequest,
  ): Promise<ApiSuccess<TaxRateDto>> {
    return {
      data: await this.glService.createTaxRate(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('tax-rates/:id')
  @RequirePermissions('tax_rate:update')
  async updateTaxRate(
    @Param('id') id: string,
    @Body() body: UpdateTaxRateRequest,
  ): Promise<ApiSuccess<TaxRateDto>> {
    return {
      data: await this.glService.updateTaxRate(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('tax-rates/:id')
  @RequirePermissions('tax_rate:delete')
  async deleteTaxRate(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteTaxRate(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('gl/accounts')
  @RequirePermissions('gl_account:read')
  async listGlAccounts(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: GlAccountDto[]; meta: PageMeta }> {
    const result = await this.glService.listAccounts(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('gl/accounts')
  @RequirePermissions('gl_account:create')
  async createGlAccount(
    @Body() body: CreateGlAccountRequest,
  ): Promise<ApiSuccess<GlAccountDto>> {
    return {
      data: await this.glService.createAccount(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/accounts/:id')
  @RequirePermissions('gl_account:update')
  async updateGlAccount(
    @Param('id') id: string,
    @Body() body: UpdateGlAccountRequest,
  ): Promise<ApiSuccess<GlAccountDto>> {
    return {
      data: await this.glService.updateAccount(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/accounts/:id')
  @RequirePermissions('gl_account:delete')
  async deleteGlAccount(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteAccount(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('gl/account-balances')
  @RequirePermissions('gl_account:read')
  async getGlAccountBalances(
    @Query('asOf') asOf?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: GlAccountBalanceDto[]; meta: PageMeta }> {
    const result = await this.glService.getAccountBalances(
      RequestContext.currentTenantId(),
      {
        asOf: asOf || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('gl/journals')
  @RequirePermissions('gl_journal:read')
  async listGlJournals(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('sourceType') sourceType?: string,
    @Query('sourceId') sourceId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: GlJournalDto[]; meta: PageMeta }> {
    const result = await this.glService.listJournals(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as GlJournalStatus) || undefined,
        sourceType: sourceType || undefined,
        sourceId: sourceId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('gl/journals/:id')
  @RequirePermissions('gl_journal:read')
  async getGlJournal(@Param('id') id: string): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.getJournal(RequestContext.currentTenantId(), id),
    };
  }

  @Post('gl/journals')
  @RequirePermissions('gl_journal:create')
  async createGlJournal(
    @Body() body: CreateGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.createJournal(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/journals/:id')
  @RequirePermissions('gl_journal:update')
  async updateGlJournal(
    @Param('id') id: string,
    @Body() body: UpdateGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.updateJournal(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/journals/:id')
  @RequirePermissions('gl_journal:delete')
  async deleteGlJournal(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteJournal(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('gl/journals/:id/post')
  @RequirePermissions('gl_journal:update')
  async postGlJournal(@Param('id') id: string): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postJournal(RequestContext.currentTenantId(), id),
    };
  }

  @Post('gl/journals/:id/submit')
  @RequirePermissions('gl_journal:update')
  async submitGlJournal(
    @Param('id') id: string,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.submitJournal(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('gl/journals/:id/reverse')
  @RequirePermissions('gl_journal:create')
  async reverseGlJournal(
    @Param('id') id: string,
    @Body() body: ReverseGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.reverseJournal(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('gl/year-end-close')
  @RequirePermissions('gl_journal:create')
  async yearEndPlClose(
    @Body() body: YearEndPlCloseRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postYearEndPlClose(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('gl/month-end-close')
  @RequirePermissions('gl_journal:create')
  async monthEndPlClose(
    @Body() body: MonthEndPlCloseRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postMonthEndPlClose(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('gl/fx-exposure')
  @RequirePermissions('gl_journal:read')
  async getFxExposure(
    @Query('asOf') asOf?: string,
    @Query('rates') ratesJson?: string,
  ): Promise<ApiSuccess<FxExposureDto>> {
    let rates: FxRevaluationRequest['rates'] | undefined;
    if (ratesJson?.trim()) {
      try {
        const parsed = JSON.parse(ratesJson) as unknown;
        if (!Array.isArray(parsed)) {
          throw new BadRequestException('finance.fxReval.ratesInvalid');
        }
        rates = parsed as FxRevaluationRequest['rates'];
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException('finance.fxReval.ratesInvalid');
      }
    }
    return {
      data: await this.glService.getFxExposure(
        RequestContext.currentTenantId(),
        { asOf, rates },
      ),
    };
  }

  @Post('gl/fx-revaluation')
  @RequirePermissions('gl_journal:create')
  async postFxRevaluation(
    @Body() body: FxRevaluationRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postFxRevaluation(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('gl/cash-flow')
  @RequirePermissions('gl_journal:read')
  async getCashFlow(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('method') method?: string,
  ): Promise<ApiSuccess<CashFlowStatementDto>> {
    if (!from || !to) {
      throw new BadRequestException('finance.cashFlow.fromAndToRequired');
    }
    return {
      data: await this.glService.getCashFlowStatement(
        RequestContext.currentTenantId(),
        { from, to, method },
      ),
    };
  }

  @Get('gl/cash-flow-mappings')
  @RequirePermissions('gl_journal:read')
  async listCashFlowMappings(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: CashFlowAccountMappingDto[]; meta: PageMeta }> {
    const result = await this.glService.listCashFlowAccountMappings(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('gl/cash-flow-mappings')
  @RequirePermissions('gl_journal:create')
  async createCashFlowMapping(
    @Body() body: CreateCashFlowAccountMappingRequest,
  ): Promise<ApiSuccess<CashFlowAccountMappingDto>> {
    return {
      data: await this.glService.createCashFlowAccountMapping(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/cash-flow-mappings/:id')
  @RequirePermissions('gl_journal:update')
  async updateCashFlowMapping(
    @Param('id') id: string,
    @Body() body: UpdateCashFlowAccountMappingRequest,
  ): Promise<ApiSuccess<CashFlowAccountMappingDto>> {
    return {
      data: await this.glService.updateCashFlowAccountMapping(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/cash-flow-mappings/:id')
  @RequirePermissions('gl_journal:delete')
  async deleteCashFlowMapping(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ id: string }>> {
    await this.glService.deleteCashFlowAccountMapping(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { id } };
  }
}
