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
  OrganizationDto,
  OrganizationType,
  TenantDto,
  UpdateTenantRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import {
  CreateOrganizationDto,
  UpdateOrganizationDto,
} from './dto/organization.dto.js';
import { OrganizationService } from './organization.service.js';

@Controller()
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('tenants/current')
  @RequirePermissions('organization:read')
  async currentTenant(): Promise<ApiSuccess<TenantDto | null>> {
    const tenants = await this.organizationService.listTenants();
    const tenantId = RequestContext.currentTenantId();
    return { data: tenants.find((tenant) => tenant.id === tenantId) ?? null };
  }

  @Put('tenants/current')
  @RequirePermissions('organization:update')
  async updateCurrentTenant(
    @Body() body: UpdateTenantRequest,
  ): Promise<ApiSuccess<TenantDto>> {
    return {
      data: await this.organizationService.updateCurrentTenant(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('organizations')
  @RequirePermissions('organization:read')
  async listOrganizations(
    @Query('type') type?: OrganizationType,
  ): Promise<ApiSuccess<OrganizationDto[]>> {
    return {
      data: await this.organizationService.listOrganizations(
        RequestContext.currentTenantId(),
        type,
      ),
    };
  }

  @Post('organizations')
  @RequirePermissions('organization:create')
  async createOrganization(
    @Body() body: CreateOrganizationDto,
  ): Promise<ApiSuccess<OrganizationDto>> {
    return {
      data: await this.organizationService.createOrganization(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('organizations/:id')
  @RequirePermissions('organization:update')
  async updateOrganization(
    @Param('id') id: string,
    @Body() body: UpdateOrganizationDto,
  ): Promise<ApiSuccess<OrganizationDto>> {
    return {
      data: await this.organizationService.updateOrganization(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('organizations/:id')
  @RequirePermissions('organization:delete')
  async deleteOrganization(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.organizationService.deleteOrganization(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }
}
