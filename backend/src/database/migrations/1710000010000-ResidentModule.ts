import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Resident module (SQLite). Additive only:
 * - complaints.title and complaints.location (nullable) for resident issue reports
 * - password_reset_codes table for the forgot-password flow
 * Numbered 1710000010000 to stay clear of the bms-development-v4 branch (…5000-…9000).
 */
export class ResidentModule1710000010000 implements MigrationInterface {
  name = 'ResidentModule1710000010000';

  public async up(q: QueryRunner): Promise<void> {
    const cols: Array<{ name: string }> = await q.query(`PRAGMA table_info('complaints')`);
    if (cols.length) {
      if (!cols.some((c) => c.name === 'title')) {
        await q.query(`ALTER TABLE "complaints" ADD COLUMN "title" varchar`);
      }
      if (!cols.some((c) => c.name === 'location')) {
        await q.query(`ALTER TABLE "complaints" ADD COLUMN "location" varchar`);
      }
    }
    await q.query(`
      CREATE TABLE IF NOT EXISTS "password_reset_codes" (
        "id" varchar PRIMARY KEY NOT NULL,
        "created_at" datetime NOT NULL DEFAULT (datetime('now')),
        "updated_at" datetime NOT NULL DEFAULT (datetime('now')),
        "created_by" varchar,
        "updated_by" varchar,
        "is_enabled" boolean NOT NULL DEFAULT (1),
        "deleted_at" datetime,
        "user_id" varchar NOT NULL,
        "code_hash" varchar NOT NULL,
        "expires_at" datetime NOT NULL,
        "attempts" integer NOT NULL DEFAULT (0),
        "used_at" datetime
      )
    `);
    if (cols.length) {
      await q.query(`CREATE INDEX IF NOT EXISTS "IDX_complaints_society_status" ON "complaints" ("society_id", "status")`);
    }
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_password_reset_codes_user" ON "password_reset_codes" ("user_id")`,
    );
  }

  public async down(): Promise<void> {
    // Additive migration: nothing is dropped, so existing data is never lost.
  }
}
