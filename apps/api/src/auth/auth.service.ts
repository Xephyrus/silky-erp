import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { IsNull, Repository } from 'typeorm';
import { loadEnv } from '@silky/config';
import type {
  AuthUserDto,
  LoginRequest,
  LoginResponse,
  LogoutRequest,
  RefreshRequest,
  RefreshResponse,
} from '@silky/contracts';
import { RefreshTokenEntity, TenantEntity, UserEntity } from '@silky/database';
import type { JwtPayload } from './jwt.strategy.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} is required`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException(`${field} is required`);
  }
  return trimmed;
}

function parseDurationToMs(value: string): number {
  const match = /^(\d+)([smhd])$/i.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return amount * multipliers[unit];
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokens: Repository<RefreshTokenEntity>,
    private readonly jwtService: JwtService,
  ) {}

  async login(input: LoginRequest): Promise<LoginResponse> {
    const email = requireTrimmed(input.email, 'email').toLowerCase();
    const password = requireTrimmed(input.password, 'password');
    const tenantSlug =
      input.tenantSlug === undefined
        ? 'demo'
        : requireTrimmed(input.tenantSlug, 'tenantSlug').toLowerCase();

    const tenant = await this.tenants.findOne({ where: { slug: tenantSlug } });
    if (!tenant) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user = await this.users.findOne({
      where: { tenantId: tenant.id, email },
      relations: ['roles', 'roles.permissions'],
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const ok = await bcrypt.compare(input.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.issueSession(user);
  }

  async refresh(input: RefreshRequest): Promise<RefreshResponse> {
    const raw = input.refreshToken?.trim();
    if (!raw) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenHash = hashRefreshToken(raw);
    const existing = await this.refreshTokens.findOne({ where: { tokenHash } });
    if (!existing) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (existing.revokedAt) {
      await this.revokeAllUserRefreshTokens(existing.tenantId, existing.userId);
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      existing.revokedAt = new Date();
      await this.refreshTokens.save(existing);
      throw new UnauthorizedException('Refresh token expired');
    }

    const user = await this.users.findOne({
      where: { id: existing.userId, tenantId: existing.tenantId },
      relations: ['roles', 'roles.permissions'],
    });
    if (!user || !user.isActive) {
      existing.revokedAt = new Date();
      await this.refreshTokens.save(existing);
      throw new UnauthorizedException('Invalid credentials');
    }

    existing.revokedAt = new Date();
    await this.refreshTokens.save(existing);

    return this.issueSession(user);
  }

  async logout(input: LogoutRequest): Promise<void> {
    const raw = input.refreshToken?.trim();
    if (!raw) {
      return;
    }
    const tokenHash = hashRefreshToken(raw);
    const existing = await this.refreshTokens.findOne({ where: { tokenHash } });
    if (!existing || existing.revokedAt) {
      return;
    }
    existing.revokedAt = new Date();
    await this.refreshTokens.save(existing);
  }

  async me(userId: string, tenantId: string): Promise<AuthUserDto> {
    const user = await this.users.findOne({
      where: { id: userId, tenantId },
      relations: ['roles', 'roles.permissions'],
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found');
    }
    return this.toAuthUser(user);
  }

  private async issueSession(user: UserEntity): Promise<LoginResponse> {
    const env = loadEnv();
    const authUser = this.toAuthUser(user);
    const accessToken = await this.issueAccessToken(authUser);
    const refreshToken = await this.createRefreshToken(user);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: env.JWT_EXPIRES_IN,
      refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
      user: authUser,
    };
  }

  private async issueAccessToken(authUser: AuthUserDto): Promise<string> {
    const payload: JwtPayload = {
      sub: authUser.id,
      tenantId: authUser.tenantId,
      email: authUser.email,
      roles: authUser.roles,
      permissions: authUser.permissions,
    };
    return this.jwtService.signAsync(payload);
  }

  private async createRefreshToken(user: UserEntity): Promise<string> {
    const env = loadEnv();
    const raw = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));
    await this.refreshTokens.save(
      this.refreshTokens.create({
        tenantId: user.tenantId,
        userId: user.id,
        tokenHash: hashRefreshToken(raw),
        expiresAt,
        revokedAt: null,
      }),
    );
    return raw;
  }

  async revokeAllRefreshTokensForUser(tenantId: string, userId: string): Promise<void> {
    await this.revokeAllUserRefreshTokens(tenantId, userId);
  }

  private async revokeAllUserRefreshTokens(
    tenantId: string,
    userId: string,
  ): Promise<void> {
    const active = await this.refreshTokens.find({
      where: { tenantId, userId, revokedAt: IsNull() },
    });
    if (active.length === 0) {
      return;
    }
    const now = new Date();
    for (const row of active) {
      row.revokedAt = now;
    }
    await this.refreshTokens.save(active);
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
