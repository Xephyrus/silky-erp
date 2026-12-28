import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Credit/debit note applications onto SI/PI (subledger allocation; no GL).
 */
export class CreditDebitNoteApplications1734370000000
  implements MigrationInterface
{
  name = 'CreditDebitNoteApplications1734370000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sales_credit_note_applications" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "sales_credit_note_id" varchar(36) NOT NULL,
        "sales_invoice_id" varchar(36) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_sales_credit_note_applications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sales_credit_note_applications_note"
          FOREIGN KEY ("sales_credit_note_id") REFERENCES "sales_credit_notes"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_scna_tenant_invoice"
      ON "sales_credit_note_applications" ("tenant_id", "sales_invoice_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_scna_tenant_note"
      ON "sales_credit_note_applications" ("tenant_id", "sales_credit_note_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "purchase_debit_note_applications" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "purchase_debit_note_id" varchar(36) NOT NULL,
        "purchase_invoice_id" varchar(36) NOT NULL,
        "amount" decimal(18,4) NOT NULL,
        "applied_at" TIMESTAMP NOT NULL,
        CONSTRAINT "PK_purchase_debit_note_applications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_purchase_debit_note_applications_note"
          FOREIGN KEY ("purchase_debit_note_id") REFERENCES "purchase_debit_notes"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pdna_tenant_invoice"
      ON "purchase_debit_note_applications" ("tenant_id", "purchase_invoice_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pdna_tenant_note"
      ON "purchase_debit_note_applications" ("tenant_id", "purchase_debit_note_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "purchase_debit_note_applications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sales_credit_note_applications"`);
  }
}
