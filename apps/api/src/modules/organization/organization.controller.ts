import { Body, Controller, Get, Post } from '@nestjs/common';
import type {
  ApiSuccess,
  CreateOrganizationRequest,
  OrganizationDto,
  TenantDto,
} from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { OrganizationService } from './organization.service.js';

@Controller()
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('tenants/current')
  async currentTenant(): Promise<ApiSuccess<TenantDto | null>> {
    const tenants = await this.organizationService.listTenants();
    const tenantId = RequestContext.currentTenantId();
    return { data: tenants.find((tenant) => tenant.id === tenantId) ?? null };
  }

  @Get('organizations')
  async listOrganizations(): Promise<ApiSuccess<OrganizationDto[]>> {
    return {
      data: await this.organizationService.listOrganizations(
        RequestContext.currentTenantId(),
      ),
    };
  }

  @Post('organizations')
  async createOrganization(
    @Body() body: CreateOrganizationRequest,
  ): Promise<ApiSuccess<OrganizationDto>> {
    return {
      data: await this.organizationService.createOrganization(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }
}
