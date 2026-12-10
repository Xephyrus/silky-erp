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
import type { RequestActor } from '../common/request-context.js';
import type { JwtPayload } from './jwt.strategy.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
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

type AuthAccessRow = {
  userId: string;
  tenantId: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isActive: boolean | number;
  roleCode: string | null;
  resource: string | null;
  action: string | null;
};

type AuthRecord = {
  user: {
    id: string;
    tenantId: string;
    email: string;
    displayName: string;
    passwordHash: string;
    isActive: boolean;
  };
  roles: string[];
  permissions: string[];
};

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
      throw new UnauthorizedException('errors.invalidCredentials');
    }

    const record = await this.loadAuthRecord({
      tenantId: tenant.id,
      email,
    });
    if (!record || !record.user.isActive) {
      throw new UnauthorizedException('errors.invalidCredentials');
    }

    const ok = await bcrypt.compare(password, record.user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('errors.invalidCredentials');
    }

    return this.issueSession(record);
  }

  async refresh(input: RefreshRequest): Promise<RefreshResponse> {
    const raw = input.refreshToken?.trim();
    if (!raw) {
      throw new UnauthorizedException('errors.invalidRefreshToken');
    }

    const tokenHash = hashRefreshToken(raw);
    const existing = await this.refreshTokens.findOne({ where: { tokenHash } });
    if (!existing) {
      throw new UnauthorizedException('errors.invalidRefreshToken');
    }

    if (existing.revokedAt) {
      await this.revokeAllUserRefreshTokens(existing.tenantId, existing.userId);
      throw new UnauthorizedException('errors.refreshTokenReuse');
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      existing.revokedAt = new Date();
      await this.refreshTokens.save(existing);
      throw new UnauthorizedException('errors.refreshTokenExpired');
    }

    const record = await this.loadAuthRecord({
      tenantId: existing.tenantId,
      userId: existing.userId,
    });
    if (!record || !record.user.isActive) {
      existing.revokedAt = new Date();
      await this.refreshTokens.save(existing);
      throw new UnauthorizedException('errors.invalidCredentials');
    }

    existing.revokedAt = new Date();
    await this.refreshTokens.save(existing);

    return this.issueSession(record);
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

  async me(actor: RequestActor): Promise<AuthUserDto> {
    // The access token already carries the signed identity/roles/permissions.
    // Avoid a DB round trip (and relation hydration) on every page load.
    return {
      id: actor.userId,
      tenantId: actor.tenantId,
      email: actor.email,
      displayName: actor.displayName,
      roles: actor.roles,
      permissions: actor.permissions,
    };
  }

  /**
   * One projected query for user + role codes + permission keys. This avoids
   * TypeORM's slow many-to-many hydration for the admin role (125 permissions).
   */
  private async loadAuthRecord(where: {
    tenantId: string;
    userId?: string;
    email?: string;
  }): Promise<AuthRecord | null> {
    const qb = this.users
      .createQueryBuilder('user')
      .leftJoin('user.roles', 'role')
      .leftJoin('role.permissions', 'permission')
      .select('user.id', 'userId')
      .addSelect('user.tenantId', 'tenantId')
      .addSelect('user.email', 'email')
      .addSelect('user.displayName', 'displayName')
      .addSelect('user.passwordHash', 'passwordHash')
      .addSelect('user.isActive', 'isActive')
      .addSelect('role.code', 'roleCode')
      .addSelect('permission.resource', 'resource')
      .addSelect('permission.action', 'action')
      .where('user.tenantId = :tenantId', { tenantId: where.tenantId });
    if (where.userId) {
      qb.andWhere('user.id = :userId', { userId: where.userId });
    }
    if (where.email) {
      qb.andWhere('user.email = :email', { email: where.email });
    }

    const rows = await qb.getRawMany<AuthAccessRow>();
    const first = rows[0];
    if (!first) {
      return null;
    }

    return {
      user: {
        id: first.userId,
        tenantId: first.tenantId,
        email: first.email,
        displayName: first.displayName,
        passwordHash: first.passwordHash,
        isActive: Boolean(first.isActive),
      },
      roles: [
        ...new Set(
          rows.flatMap((row) => (row.roleCode ? [row.roleCode] : [])),
        ),
      ].sort(),
      permissions: [
        ...new Set(
          rows.flatMap((row) =>
            row.resource && row.action
              ? [`${row.resource}:${row.action}`]
              : [],
          ),
        ),
      ].sort(),
    };
  }

  private toAuthUser(record: AuthRecord): AuthUserDto {
    return {
      id: record.user.id,
      tenantId: record.user.tenantId,
      email: record.user.email,
      displayName: record.user.displayName,
      roles: record.roles,
      permissions: record.permissions,
    };
  }

  private async issueSession(record: AuthRecord): Promise<LoginResponse> {
    const env = loadEnv();
    const authUser = this.toAuthUser(record);
    const accessToken = await this.issueAccessToken(authUser);
    const refreshToken = await this.createRefreshToken(
      record.user.tenantId,
      record.user.id,
    );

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
      displayName: authUser.displayName,
      roles: authUser.roles,
      permissions: authUser.permissions,
    };
    return this.jwtService.signAsync(payload);
  }

  private async createRefreshToken(
    tenantId: string,
    userId: string,
  ): Promise<string> {
    const env = loadEnv();
    const raw = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));
    await this.refreshTokens.save(
      this.refreshTokens.create({
        tenantId,
        userId,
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
}
