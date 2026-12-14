import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Per-work-center FG→FG changeover minutes (matrix lite).
 * fromItemId / toItemId use literal `*` for any finished good.
 */
@Entity({ name: 'work_center_changeover_rules' })
@Index(
  'UQ_wc_changeover_rules_alive',
  ['tenantId', 'workCenterId', 'fromItemId', 'toItemId'],
  {
    unique: true,
    where: '"deleted_at" IS NULL',
  },
)
@Index(['tenantId', 'workCenterId'])
export class WorkCenterChangeoverRuleEntity extends TenantBaseEntity {
  @Column({ name: 'work_center_id', type: 'varchar', length: 36 })
  workCenterId!: string;

  /**
   * Previous WO finished-good item id, or `*` for any.
   */
  @Column({ name: 'from_item_id', type: 'varchar', length: 36 })
  fromItemId!: string;

  /**
   * Next WO finished-good item id, or `*` for any.
   */
  @Column({ name: 'to_item_id', type: 'varchar', length: 36 })
  toItemId!: string;

  @Column({
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  minutes!: string;
}
