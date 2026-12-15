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
  CreateRoleRequest,
  PageMeta,
  PermissionDto,
  RoleDto,
  SetRolePermissionsRequest,
  UpdateRoleRequest,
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
  async listRoles(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: RoleDto[]; meta: PageMeta }> {
    const result = await this.rbacService.listRoles(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('roles')
  @RequirePermissions('role:create')
  async createRole(@Body() body: CreateRoleRequest): Promise<ApiSuccess<RoleDto>> {
    return {
      data: await this.rbacService.createRole(RequestContext.currentTenantId(), body),
    };
  }

  @Put('roles/:id')
  @RequirePermissions('role:update')
  async updateRole(
    @Param('id') id: string,
    @Body() body: UpdateRoleRequest,
  ): Promise<ApiSuccess<RoleDto>> {
    return {
      data: await this.rbacService.updateRole(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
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

  @Delete('roles/:id')
  @RequirePermissions('role:delete')
  async deleteRole(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.rbacService.deleteRole(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }
}
