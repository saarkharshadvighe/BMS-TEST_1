import { MigrationInterface, QueryRunner } from 'typeorm';

export class JoinRequestsAndEmailVerification1710000007000
  implements MigrationInterface
{
  name = 'JoinRequestsAndEmailVerification1710000007000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "join_requests" (
        "id" varchar PRIMARY KEY NOT NULL,
        "created_at" datetime NOT NULL DEFAULT (datetime('now')),
        "updated_at" datetime NOT NULL DEFAULT (datetime('now')),
        "deleted_at" datetime,
        "created_by" varchar,
        "updated_by" varchar,
        "is_enabled" boolean NOT NULL DEFAULT 1,
        "distributor_id" varchar NOT NULL,
        "business_type" varchar NOT NULL,
        "business_name" varchar NOT NULL,
        "business_email" varchar NOT NULL,
        "business_phone" varchar NOT NULL,
        "city" varchar NOT NULL,
        "state" varchar NOT NULL,
        "address" varchar,
        "gstin" varchar,
        "rera" varchar,
        "applicant_name" varchar NOT NULL,
        "applicant_email" varchar NOT NULL,
        "applicant_phone" varchar NOT NULL,
        "designation" varchar,
        "password_hash" varchar NOT NULL,
        "status" varchar NOT NULL DEFAULT ('PENDING'),
        "rejection_reason" varchar,
        "decided_at" datetime,
        "decided_by_user_id" varchar,
        "created_business_id" varchar
      )`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "email_verification_codes" (
        "id" varchar PRIMARY KEY NOT NULL,
        "created_at" datetime NOT NULL DEFAULT (datetime('now')),
        "updated_at" datetime NOT NULL DEFAULT (datetime('now')),
        "deleted_at" datetime,
        "created_by" varchar,
        "updated_by" varchar,
        "is_enabled" boolean NOT NULL DEFAULT 1,
        "user_id" varchar NOT NULL,
        "code_hash" varchar NOT NULL,
        "expires_at" datetime NOT NULL,
        "attempts" integer NOT NULL DEFAULT (0)
      )`,
    );
    if (!(await queryRunner.hasColumn('users', 'email_verified'))) {
      await queryRunner.query(`ALTER TABLE "users" ADD COLUMN "email_verified" boolean NOT NULL DEFAULT 1`);
    }
    if (!(await queryRunner.hasColumn('distributors', 'allow_join_requests'))) {
      await queryRunner.query(`ALTER TABLE "distributors" ADD COLUMN "allow_join_requests" boolean NOT NULL DEFAULT 1`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "distributors" DROP COLUMN "allow_join_requests"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "email_verified"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "email_verification_codes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "join_requests"`);
  }
}
