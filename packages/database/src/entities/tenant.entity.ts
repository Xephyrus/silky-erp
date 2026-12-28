import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'tenants' })
export class TenantEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 80, unique: true })
  slug!: string;

  /** Functional / GL currency (ISO 4217). Doc FX converts into this. */
  @Column({ name: 'base_currency', type: 'varchar', length: 3, default: 'CNY' })
  baseCurrency!: string;

  /**
   * AP three-way match: allowed over-bill qty vs PO received, percent.
   * `alreadyInvoiced + billed ≤ received × (1 + pct/100)`.
   */
  @Column({
    name: 'ap_match_qty_tolerance_pct',
    type: 'decimal',
    precision: 8,
    scale: 4,
    default: 0,
  })
  apMatchQtyTolerancePct!: string;

  /**
   * AP three-way match: allowed |billed−PO| / |PO| × 100 for unit price.
   */
  @Column({
    name: 'ap_match_price_tolerance_pct',
    type: 'decimal',
    precision: 8,
    scale: 4,
    default: 2,
  })
  apMatchPriceTolerancePct!: string;

  @CreateDateColumn({ name: 'created_at', type: dateTimeType() })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: dateTimeType() })
  updatedAt!: Date;
}
