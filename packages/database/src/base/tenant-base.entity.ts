import { randomUUID } from 'node:crypto';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { dateTimeType } from '../column-types.js';

/**
 * Shared-schema multi-tenant base (Gauzy-inspired).
 * Column types stay portable across sql.js (local) and Postgres (Neon).
 * IDs are varchar(36) so FKs declared as varchar join cleanly on Postgres
 * (native uuid ≠ character varying).
 */
export abstract class TenantBaseEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id!: string;

  @Column({ name: 'tenant_id', type: 'varchar', length: 36 })
  tenantId!: string;

  @CreateDateColumn({ name: 'created_at', type: dateTimeType() })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: dateTimeType() })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: dateTimeType(), nullable: true })
  deletedAt!: Date | null;

  @BeforeInsert()
  protected ensureId(): void {
    if (!this.id) {
      this.id = randomUUID();
    }
  }
}
