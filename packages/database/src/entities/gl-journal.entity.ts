import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { GlJournalStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'gl_journals' })
@Index(['tenantId', 'number'], { unique: true })
/**
 * Auto-post idempotency for document-sourced journals.
 * Manual journals leave sourceType/sourceId null (NULLs are distinct in UNIQUE).
 */
@Index(['tenantId', 'sourceType', 'sourceId'], { unique: true })
export class GlJournalEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: GlJournalStatus;

  /** e.g. sales_invoice / purchase_invoice / sales_payment / manual */
  @Column({ name: 'source_type', type: 'varchar', length: 64, nullable: true })
  sourceType!: string | null;

  @Column({ name: 'source_id', type: 'varchar', length: 128, nullable: true })
  sourceId!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  memo!: string | null;

  /** Accounting date YYYY-MM-DD (period close key). */
  @Column({
    name: 'entry_date',
    type: 'varchar',
    length: 10,
    /** Default eases sql.js/Postgres synchronize when adding the column onto old rows. */
    default: '1970-01-01',
  })
  entryDate!: string;

  /** When set, this journal reverses another POSTED journal. */
  @Column({ name: 'reverses_journal_id', type: 'varchar', length: 36, nullable: true })
  reversesJournalId!: string | null;

  @Column({ name: 'posted_at', type: dateTimeType(), nullable: true })
  postedAt!: Date | null;
}

@Entity({ name: 'gl_journal_lines' })
export class GlJournalLineEntity extends TenantBaseEntity {
  @Column({ name: 'journal_id', type: 'varchar', length: 36 })
  @ForeignKey(() => GlJournalEntity, {
    name: 'FK_gl_journal_lines_journal',
    onDelete: 'CASCADE',
  })
  journalId!: string;

  @Column({ name: 'account_id', type: 'varchar', length: 36 })
  accountId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4, default: 0 })
  debit!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4, default: 0 })
  credit!: string;

  /** Foreign-currency debit (cash accounts with currency ≠ base). */
  @Column({
    name: 'foreign_debit',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  foreignDebit!: string | null;

  /** Foreign-currency credit (cash accounts with currency ≠ base). */
  @Column({
    name: 'foreign_credit',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  foreignCredit!: string | null;

  /** Doc/foreign → base rate used when foreign_* set. */
  @Column({
    name: 'exchange_rate',
    type: 'decimal',
    precision: 18,
    scale: 8,
    nullable: true,
  })
  exchangeRate!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  memo!: string | null;
}
