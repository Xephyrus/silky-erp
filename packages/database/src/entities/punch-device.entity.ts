import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Punch-clock device registry (vendor-format ingest lite).
 * Raw token is never stored — only sha256 hex in tokenHash.
 */
@Entity({ name: 'punch_devices' })
@Index(['tenantId', 'code'], { unique: true })
@Index(['tokenHash'], { unique: true })
export class PunchDeviceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** GENERIC | ATTLOG | HIK_JSON */
  @Column({ name: 'vendor_format', type: 'varchar', length: 32, default: 'GENERIC' })
  vendorFormat!: string;

  /** sha256 hex of the device bearer token. */
  @Column({ name: 'token_hash', type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
