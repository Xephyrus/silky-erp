import type { MigrationInterface, QueryRunner } from 'typeorm';

type Fk = {
  name: string;
  table: string;
  column: string;
  parent: string;
  onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT';
  nullable?: boolean;
};

const FKS: Fk[] = [
  {
    name: 'FK_approval_decisions_request',
    table: 'approval_decisions',
    column: 'request_id',
    parent: 'approval_requests',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_approval_decisions_user',
    table: 'approval_decisions',
    column: 'user_id',
    parent: 'users',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_approval_decisions_role',
    table: 'approval_decisions',
    column: 'role_id',
    parent: 'roles',
    onDelete: 'SET NULL',
    nullable: true,
  },
  {
    name: 'FK_punch_events_employee',
    table: 'punch_events',
    column: 'employee_id',
    parent: 'employees',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_payroll_gl_mappings_expense',
    table: 'payroll_gl_mappings',
    column: 'expense_account_id',
    parent: 'gl_accounts',
    onDelete: 'RESTRICT',
  },
  {
    name: 'FK_payroll_gl_mappings_wages',
    table: 'payroll_gl_mappings',
    column: 'wages_payable_account_id',
    parent: 'gl_accounts',
    onDelete: 'RESTRICT',
  },
  {
    name: 'FK_payroll_gl_mappings_social',
    table: 'payroll_gl_mappings',
    column: 'social_payable_account_id',
    parent: 'gl_accounts',
    onDelete: 'RESTRICT',
  },
  {
    name: 'FK_cash_flow_mappings_account',
    table: 'cash_flow_account_mappings',
    column: 'account_id',
    parent: 'gl_accounts',
    onDelete: 'CASCADE',
  },
];

/**
 * New approval/punch/payroll-mapping/cash-flow tables were created without
 * FKs. Clean orphan rows first (soft-deleted parents still exist, so only hard
 * orphans are removed), then add constraints idempotently.
 */
export class NewTableForeignKeys1734170000000 implements MigrationInterface {
  name = 'NewTableForeignKeys1734170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "approval_decisions" d
      WHERE NOT EXISTS (
        SELECT 1 FROM "approval_requests" r WHERE r."id" = d."request_id"
      ) OR NOT EXISTS (
        SELECT 1 FROM "users" u WHERE u."id" = d."user_id"
      )
    `);
    await queryRunner.query(`
      UPDATE "approval_decisions" d
      SET "role_id" = NULL
      WHERE "role_id" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "roles" r WHERE r."id" = d."role_id"
      )
    `);
    await queryRunner.query(`
      DELETE FROM "punch_events" p
      WHERE NOT EXISTS (
        SELECT 1 FROM "employees" e WHERE e."id" = p."employee_id"
      )
    `);
    await queryRunner.query(`
      DELETE FROM "payroll_gl_mappings" m
      WHERE NOT EXISTS (SELECT 1 FROM "gl_accounts" a WHERE a."id" = m."expense_account_id")
         OR NOT EXISTS (SELECT 1 FROM "gl_accounts" a WHERE a."id" = m."wages_payable_account_id")
         OR NOT EXISTS (SELECT 1 FROM "gl_accounts" a WHERE a."id" = m."social_payable_account_id")
    `);
    await queryRunner.query(`
      DELETE FROM "cash_flow_account_mappings" m
      WHERE NOT EXISTS (
        SELECT 1 FROM "gl_accounts" a WHERE a."id" = m."account_id"
      )
    `);

    for (const fk of FKS) {
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = '${fk.name}'
          ) THEN
            ALTER TABLE "${fk.table}"
            ADD CONSTRAINT "${fk.name}"
            FOREIGN KEY ("${fk.column}")
            REFERENCES "${fk.parent}" ("id")
            ON DELETE ${fk.onDelete};
          END IF;
        END $$;
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const fk of [...FKS].reverse()) {
      await queryRunner.query(`
        ALTER TABLE "${fk.table}" DROP CONSTRAINT IF EXISTS "${fk.name}"
      `);
    }
  }
}
