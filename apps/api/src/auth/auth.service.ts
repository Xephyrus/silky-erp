import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { loadEnv } from '@silky/config';
import type { AuthUserDto, LoginRequest, LoginResponse } from '@silky/contracts';
import { TenantEntity, UserEntity } from '@silky/database';
import type { JwtPayload } from './jwt.strategy.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
    private readonly jwtService: JwtService,
  ) {}

  async login(input: LoginRequest): Promise<LoginResponse> {
    const email = input.email.trim().toLowerCase();
    const tenantSlug = (input.tenantSlug ?? 'demo').trim().toLowerCase();

    const tenant = await this.tenants.findOne({ where: { slug: tenantSlug } });
    if (!tenant) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user = await this.users.findOne({
      where: { tenantId: tenant.id, email },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const ok = await bcrypt.compare(input.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const authUser = this.toAuthUser(user);
    const payload: JwtPayload = {
      sub: authUser.id,
      tenantId: authUser.tenantId,
      email: authUser.email,
      roles: authUser.roles,
      permissions: authUser.permissions,
    };

    const env = loadEnv();
    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: env.JWT_EXPIRES_IN,
      user: authUser,
    };
  }

  async me(userId: string, tenantId: string): Promise<AuthUserDto> {
    const user = await this.users.findOne({ where: { id: userId, tenantId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found');
    }
    return this.toAuthUser(user);
  }

  private toAuthUser(user: UserEntity): AuthUserDto {
    const roles = (user.roles ?? []).map((role) => role.code);
    const permissions = [
      ...new Set(
        (user.roles ?? []).flatMap((role) =>
          (role.permissions ?? []).map((p) => `${p.resource}:${p.action}`),
        ),
      ),
    ];

    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      displayName: user.displayName,
      roles,
      permissions,
    };
  }
}
