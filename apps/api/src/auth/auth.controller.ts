import { Body, Controller, Get, Post } from '@nestjs/common';
import type { ApiSuccess, LoginRequest, LoginResponse, AuthUserDto } from '@silky/contracts';
import { CurrentUser } from '../common/current-user.decorator.js';
import { Public } from '../common/public.decorator.js';
import type { RequestActor } from '../common/request-context.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  async login(@Body() body: LoginRequest): Promise<ApiSuccess<LoginResponse>> {
    return { data: await this.authService.login(body) };
  }

  @Get('me')
  async me(@CurrentUser() user: RequestActor): Promise<ApiSuccess<AuthUserDto>> {
    return { data: await this.authService.me(user.userId, user.tenantId) };
  }
}
