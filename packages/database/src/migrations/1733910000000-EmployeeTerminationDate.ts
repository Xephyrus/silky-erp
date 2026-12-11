import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Employee employment end date for historical payroll eligibility / proration.
 */
export class EmployeeTerminationDate1733910000000 implements MigrationInterface {
  name = 'EmployeeTerminationDate1733910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "employees"
      ADD COLUMN IF NOT EXISTS "termination_date" varchar(10) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "employees" DROP COLUMN IF EXISTS "termination_date"
    `);
  }
}
