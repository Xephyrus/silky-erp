import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import type {
  ApiSuccess,
  ApprovalRequestDto,
  DecideApprovalRequestRequest,
  PageMeta,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { ApprovalService } from './approval.service.js';

@Controller()
export class ApprovalController {
  constructor(private readonly approvalService: ApprovalService) {}

  @Get('approval-requests')
  @RequirePermissions('approval_request:read')
  async list(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: ApprovalRequestStatus,
    @Query('documentType') documentType?: ApprovalDocumentType,
    @Query('documentId') documentId?: string,
  ): Promise<{ data: ApprovalRequestDto[]; meta: PageMeta }> {
    const result = await this.approvalService.list(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status,
        documentType,
        documentId,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('approval-requests/:id')
  @RequirePermissions('approval_request:read')
  async get(@Param('id') id: string): Promise<ApiSuccess<ApprovalRequestDto>> {
    return {
      data: await this.approvalService.get(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('approval-requests/:id/approve')
  @RequirePermissions('approval_request:update')
  async approve(
    @Param('id') id: string,
    @Body() body: DecideApprovalRequestRequest,
  ): Promise<ApiSuccess<ApprovalRequestDto>> {
    return {
      data: await this.approvalService.approve(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('approval-requests/:id/reject')
  @RequirePermissions('approval_request:update')
  async reject(
    @Param('id') id: string,
    @Body() body: DecideApprovalRequestRequest,
  ): Promise<ApiSuccess<ApprovalRequestDto>> {
    return {
      data: await this.approvalService.reject(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('approval-requests/:id/cancel')
  @RequirePermissions('approval_request:update')
  async cancel(
    @Param('id') id: string,
    @Body() body: DecideApprovalRequestRequest,
  ): Promise<ApiSuccess<ApprovalRequestDto>> {
    return {
      data: await this.approvalService.cancel(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }
}
