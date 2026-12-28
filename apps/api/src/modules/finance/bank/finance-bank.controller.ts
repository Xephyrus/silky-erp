import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  ApiSuccess,
  BankAccountDto,
  BankReconCandidateDto,
  BankReconMatchSuggestionDto,
  BankStatementDto,
  ConfirmBankReconMatchesRequest,
  CreateBankAccountRequest,
  CreateBankStatementRequest,
  ImportBankStatementRequest,
  MatchBankStatementLineRequest,
  PageMeta,
  UpdateBankAccountRequest,
  UpdateBankStatementRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../../common/permissions.decorator.js';
import { RequestContext } from '../../../common/request-context.js';
import { BankReconService } from './bank-recon.service.js';

@Controller()
export class FinanceBankController {
  constructor(private readonly bankRecon: BankReconService) {}

  @Get('bank-accounts')
  @RequirePermissions('bank_account:read')
  async listBankAccounts(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: BankAccountDto[]; meta: PageMeta }> {
    const result = await this.bankRecon.listBankAccounts(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('bank-accounts')
  @RequirePermissions('bank_account:create')
  async createBankAccount(
    @Body() body: CreateBankAccountRequest,
  ): Promise<ApiSuccess<BankAccountDto>> {
    return {
      data: await this.bankRecon.createBankAccount(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('bank-accounts/:id')
  @RequirePermissions('bank_account:update')
  async updateBankAccount(
    @Param('id') id: string,
    @Body() body: UpdateBankAccountRequest,
  ): Promise<ApiSuccess<BankAccountDto>> {
    return {
      data: await this.bankRecon.updateBankAccount(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('bank-accounts/:id')
  @RequirePermissions('bank_account:delete')
  async deleteBankAccount(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.bankRecon.deleteBankAccount(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('bank-accounts/:id/recon-candidates')
  @RequirePermissions('bank_statement:read')
  async listBankReconCandidates(
    @Param('id') id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<ApiSuccess<BankReconCandidateDto[]>> {
    return {
      data: await this.bankRecon.listCandidates(
        RequestContext.currentTenantId(),
        id,
        { from: from || undefined, to: to || undefined },
      ),
    };
  }

  @Get('bank-statements')
  @RequirePermissions('bank_statement:read')
  async listBankStatements(
    @Query('bankAccountId') bankAccountId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: BankStatementDto[]; meta: PageMeta }> {
    const result = await this.bankRecon.listStatements(
      RequestContext.currentTenantId(),
      {
        bankAccountId: bankAccountId || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('bank-statements/:id')
  @RequirePermissions('bank_statement:read')
  async getBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.getStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('bank-statements')
  @RequirePermissions('bank_statement:create')
  async createBankStatement(
    @Body() body: CreateBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.createStatement(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('bank-statements/:id')
  @RequirePermissions('bank_statement:update')
  async updateBankStatement(
    @Param('id') id: string,
    @Body() body: UpdateBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.updateStatement(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('bank-statements/:id')
  @RequirePermissions('bank_statement:delete')
  async deleteBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.bankRecon.deleteStatement(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('bank-statements/:id/import')
  @RequirePermissions('bank_statement:update')
  async importBankStatementLines(
    @Param('id') id: string,
    @Body() body: ImportBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.importLines(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('bank-statements/:id/match-suggestions')
  @RequirePermissions('bank_statement:read')
  async listBankReconMatchSuggestions(
    @Param('id') id: string,
    @Query('dateWindowDays') dateWindowDays?: string,
  ): Promise<ApiSuccess<BankReconMatchSuggestionDto[]>> {
    return {
      data: await this.bankRecon.listMatchSuggestions(
        RequestContext.currentTenantId(),
        id,
        {
          dateWindowDays:
            dateWindowDays === undefined || dateWindowDays === ''
              ? undefined
              : Number(dateWindowDays),
        },
      ),
    };
  }

  @Post('bank-statements/:id/confirm-matches')
  @RequirePermissions('bank_statement:update')
  async confirmBankReconMatches(
    @Param('id') id: string,
    @Body() body: ConfirmBankReconMatchesRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.confirmMatches(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('bank-statements/:id/match')
  @RequirePermissions('bank_statement:update')
  async matchBankStatementLine(
    @Param('id') id: string,
    @Body() body: MatchBankStatementLineRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.matchLine(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('bank-statements/:id/unmatch')
  @RequirePermissions('bank_statement:update')
  async unmatchBankStatementLine(
    @Param('id') id: string,
    @Body() body: { lineId: string },
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.unmatchLine(
        RequestContext.currentTenantId(),
        id,
        body.lineId,
      ),
    };
  }

  @Post('bank-statements/:id/complete')
  @RequirePermissions('bank_statement:update')
  async completeBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.completeStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('bank-statements/:id/reopen')
  @RequirePermissions('bank_statement:update')
  async reopenBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.reopenStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
