import { Controller, Get } from '@nestjs/common';
import type { ApiSuccess, UserDto } from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { IdentityService } from './identity.service.js';

@Controller('users')
export class IdentityController {
  constructor(private readonly identityService: IdentityService) {}

  @Get()
  async listUsers(): Promise<ApiSuccess<UserDto[]>> {
    return {
      data: await this.identityService.listUsers(RequestContext.currentTenantId()),
    };
  }
}
