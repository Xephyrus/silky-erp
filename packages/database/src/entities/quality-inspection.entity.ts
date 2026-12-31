import { Column, Entity, Index } from 'typeorm';
import { QualityInspectionSourceType, QualityInspectionStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'quality_inspections' })
@Index('IDX_quality_inspections_tenant_number', ['tenantId', 'number'], {
  unique: true,
})
@Index('IDX_quality_inspections_tenant_status', ['tenantId', 'status'])
@Index('IDX_quality_inspections_tenant_source', ['tenantId', 'sourceType', 'sourceId'])
export class QualityInspectionEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  /** Cumulative accepted quantity; quantity - accepted - rejected = pending. */
  @Column({
    name: 'accepted_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  acceptedQuantity!: string;

  /** Cumulative rejected/scrapped quantity. */
  @Column({
    name: 'rejected_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  rejectedQuantity!: string;

  /** Cumulative accepted quantity classified as concession acceptance. */
  @Column({
    name: 'concession_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  concessionQuantity!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  binId!: string;

  /** Empty string = unlotted pool. */
  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  @Column({ name: 'source_type', type: 'varchar', length: 32 })
  sourceType!: QualityInspectionSourceType;

  @Column({ name: 'source_id', type: 'varchar', length: 36 })
  sourceId!: string;

  @Column({ name: 'source_line_id', type: 'varchar', length: 36, nullable: true })
  sourceLineId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: QualityInspectionStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  notes!: string | null;

  /**
   * JSON string[] of serial codes held with this QI when item is serialTracked.
   * Consumed on fail; ignored on pass.
   */
  @Column({ name: 'serial_numbers_json', type: 'text', nullable: true })
  serialNumbersJson!: string | null;

  /**
   * JSON map code → ACCEPTED|REJECTED for incremental serial decisions.
   * The original held codes stay in serialNumbersJson for audit.
   */
  @Column({ name: 'serial_decisions_json', type: 'text', nullable: true })
  serialDecisionsJson!: string | null;

  /**
   * JSON QiDecisionLayer[] appended on each pass/fail for LIFO undoPass/undoFail.
   * Legacy rows without layers cannot reverse decisions.
   */
  @Column({ name: 'decision_layers_json', type: 'text', nullable: true })
  decisionLayersJson!: string | null;
}
