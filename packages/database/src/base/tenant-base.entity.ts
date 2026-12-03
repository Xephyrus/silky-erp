import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { dateTimeType } from '../column-types.js';

/**
 * Shared-schema multi-tenant base (Gauzy-inspired).
 * Column types stay portable across sql.js (local) and Postgres (Neon).
 */
export abstract class TenantBaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'varchar', length: 36 })
  tenantId!: string;

  @CreateDateColumn({ name: 'created_at', type: dateTimeType() })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: dateTimeType() })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: dateTimeType(), nullable: true })
  deletedAt!: Date | null;
}
