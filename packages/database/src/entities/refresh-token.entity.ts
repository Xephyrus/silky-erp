import { Column, Entity } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'refresh_tokens' })
export class RefreshTokenEntity extends TenantBaseEntity {
  @Column({ name: 'user_id', type: 'varchar', length: 36 })
  userId!: string;

  @Column({ name: 'token_hash', type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ name: 'expires_at', type: dateTimeType() })
  expiresAt!: Date;

  @Column({ name: 'revoked_at', type: dateTimeType(), nullable: true })
  revokedAt!: Date | null;
}
