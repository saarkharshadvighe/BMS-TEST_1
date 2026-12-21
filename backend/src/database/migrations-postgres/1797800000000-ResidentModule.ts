import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PostgreSQL equivalent of SQLite migration 1710000010000-ResidentModule.
 * Additive only: two nullable complaint columns and the password_reset_codes table.
 */
export class ResidentModule1797800000000 implements MigrationInterface {
  name = 'ResidentModule1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "title" character varying`);
    await queryRunner.query(`ALTER TABLE "complaints" ADD COLUMN IF NOT EXISTS "location" character varying`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "password_reset_codes" (
        "id" character varying NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "created_by" character varying,
        "updated_by" character varying,
        "is_enabled" boolean NOT NULL DEFAULT true,
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "user_id" character varying NOT NULL,
        "code_hash" character varying NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "used_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_password_reset_codes_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_password_reset_codes_user" ON "password_reset_codes" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_complaints_society_status" ON "complaints" ("society_id", "status")`,
    );
  }

  public async down(): Promise<void> {
    // Additive migration: nothing is dropped.
  }
}
