import { Column, Entity, Index } from 'typeorm';
import type { BankStatementStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'bank_statements' })
@Index(['tenantId', 'bankAccountId', 'statementDate'])
export class BankStatementEntity extends TenantBaseEntity {
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36 })
  bankAccountId!: string;

  /** ISO date YYYY-MM-DD */
  @Column({ name: 'statement_date', type: 'varchar', length: 10 })
  statementDate!: string;

  @Column({ name: 'opening_balance', type: 'decimal', precision: 18, scale: 4 })
  openingBalance!: string;

  @Column({ name: 'closing_balance', type: 'decimal', precision: 18, scale: 4 })
  closingBalance!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: BankStatementStatus;

  @Column({ name: 'reconciled_at', type: dateTimeType(), nullable: true })
  reconciledAt!: Date | null;
}

@Entity({ name: 'bank_statement_lines' })
export class BankStatementLineEntity extends TenantBaseEntity {
  @Column({ name: 'statement_id', type: 'varchar', length: 36 })
  statementId!: string;

  /** ISO date YYYY-MM-DD */
  @Column({ name: 'txn_date', type: 'varchar', length: 10 })
  txnDate!: string;

  /** Inflow positive, outflow negative. */
  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  memo!: string | null;

  @Column({ name: 'matched_journal_line_id', type: 'varchar', length: 36, nullable: true })
  matchedJournalLineId!: string | null;
}
