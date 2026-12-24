import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserTokenVersionAndResetTokens1700000000010 implements MigrationInterface {
  name = 'AddUserTokenVersionAndResetTokens1700000000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cols: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("users")`);
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('token_version')) {
      await queryRunner.query(
        `ALTER TABLE "users" ADD COLUMN "token_version" integer NOT NULL DEFAULT (0)`,
      );
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
        "id" varchar PRIMARY KEY NOT NULL,
        "user_id" varchar NOT NULL,
        "token_hash" varchar NOT NULL UNIQUE,
        "expires_at" datetime NOT NULL,
        "used_at" datetime,
        "created_at" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_prt_user_id" ON "password_reset_tokens" ("user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_prt_user_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "password_reset_tokens"`);
  }
}
