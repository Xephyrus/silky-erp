import { Column, Entity, ForeignKey, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { WorkOrderEntity } from './work-order.entity.js';

/**
 * Request-level idempotency guard for work-order issue/complete retries.
 * The whole action runs under the work-order row lock, so a duplicate key is
 * observed after the first request commits and can safely return the current
 * work-order state without repeating stock/GL side effects.
 */
@Entity({ name: 'work_order_action_requests' })
@Index(['tenantId', 'workOrderId', 'action', 'requestKey'], {
  unique: true,
})
export class WorkOrderActionRequestEntity extends TenantBaseEntity {
  @Column({ name: 'work_order_id', type: 'varchar', length: 36 })
  @ForeignKey(() => WorkOrderEntity, {
    name: 'FK_work_order_action_requests_order',
    onDelete: 'CASCADE',
  })
  workOrderId!: string;

  @Column({ type: 'varchar', length: 16 })
  action!: string;

  @Column({ name: 'request_key', type: 'varchar', length: 120 })
  requestKey!: string;
}
