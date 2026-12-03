import { Body, Controller, Get, Post } from '@nestjs/common';
import type {
  ApiSuccess,
  AuthUserDto,
  LoginRequest,
  LoginResponse,
  LogoutRequest,
  RefreshRequest,
  RefreshResponse,
} from '@silky/contracts';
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

  @Public()
  @Post('refresh')
  async refresh(@Body() body: RefreshRequest): Promise<ApiSuccess<RefreshResponse>> {
    return { data: await this.authService.refresh(body) };
  }

  @Public()
  @Post('logout')
  async logout(@Body() body: LogoutRequest): Promise<ApiSuccess<{ ok: true }>> {
    await this.authService.logout(body);
    return { data: { ok: true } };
  }

  @Get('me')
  async me(@CurrentUser() user: RequestActor): Promise<ApiSuccess<AuthUserDto>> {
    return { data: await this.authService.me(user.userId, user.tenantId) };
  }
}
