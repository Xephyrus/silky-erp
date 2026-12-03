import { Controller, Get } from '@nestjs/common';
import type { ApiSuccess, RoleDto } from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { RbacService } from './rbac.service.js';

@Controller('roles')
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get()
  async listRoles(): Promise<ApiSuccess<RoleDto[]>> {
    return {
      data: await this.rbacService.listRoles(RequestContext.currentTenantId()),
    };
  }
}
