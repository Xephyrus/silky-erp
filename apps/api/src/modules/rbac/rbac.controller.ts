import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import type {
  ApiSuccess,
  CreateRoleRequest,
  PermissionDto,
  RoleDto,
  SetRolePermissionsRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { RbacService } from './rbac.service.js';

@Controller()
export class RbacController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('permissions')
  @RequirePermissions('role:read')
  async listPermissions(): Promise<ApiSuccess<PermissionDto[]>> {
    return { data: await this.rbacService.listPermissions() };
  }

  @Get('roles')
  @RequirePermissions('role:read')
  async listRoles(): Promise<ApiSuccess<RoleDto[]>> {
    return {
      data: await this.rbacService.listRoles(RequestContext.currentTenantId()),
    };
  }

  @Post('roles')
  @RequirePermissions('role:create')
  async createRole(@Body() body: CreateRoleRequest): Promise<ApiSuccess<RoleDto>> {
    return {
      data: await this.rbacService.createRole(RequestContext.currentTenantId(), body),
    };
  }

  @Put('roles/:id/permissions')
  @RequirePermissions('role:update')
  async setRolePermissions(
    @Param('id') id: string,
    @Body() body: SetRolePermissionsRequest,
  ): Promise<ApiSuccess<RoleDto>> {
    return {
      data: await this.rbacService.setRolePermissions(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }
}
