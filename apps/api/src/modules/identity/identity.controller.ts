import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  ApiSuccess,
  AssignRolesRequest,
  CreateUserRequest,
  PageMeta,
  SetUserPasswordRequest,
  UpdateUserRequest,
  UserDto,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { RbacService } from '../rbac/rbac.service.js';
import { IdentityService } from './identity.service.js';

@Controller('users')
export class IdentityController {
  constructor(
    private readonly identityService: IdentityService,
    private readonly rbacService: RbacService,
  ) {}

  @Get()
  @RequirePermissions('user:read')
  async listUsers(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: UserDto[]; meta: PageMeta }> {
    const result = await this.identityService.listUsers(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post()
  @RequirePermissions('user:create')
  async createUser(@Body() body: CreateUserRequest): Promise<ApiSuccess<UserDto>> {
    return {
      data: await this.identityService.createUser(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put(':id')
  @RequirePermissions('user:update')
  async updateUser(
    @Param('id') id: string,
    @Body() body: UpdateUserRequest,
  ): Promise<ApiSuccess<UserDto>> {
    return {
      data: await this.identityService.updateUser(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Put(':id/password')
  @RequirePermissions('user:update')
  async setPassword(
    @Param('id') id: string,
    @Body() body: SetUserPasswordRequest,
  ): Promise<ApiSuccess<UserDto>> {
    return {
      data: await this.identityService.setPassword(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Put(':id/roles')
  @RequirePermissions('user:update')
  async assignRoles(
    @Param('id') id: string,
    @Body() body: AssignRolesRequest,
  ): Promise<ApiSuccess<UserDto>> {
    return {
      data: await this.rbacService.assignUserRoles(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }
}
