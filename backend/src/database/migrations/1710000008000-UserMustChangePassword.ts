import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Accounts created with a temporary password (Society Heads appointed with
 * credentials, residents added directly by a Society Head) must set their own
 * password on first sign-in. Existing accounts default to 0 (no change forced).
 */
export class UserMustChangePassword1710000008000 implements MigrationInterface {
  name = 'UserMustChangePassword1710000008000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("users")`);
    if (!columns.some((c) => c.name === 'must_change_password')) {
      await queryRunner.query(
        `ALTER TABLE "users" ADD COLUMN "must_change_password" boolean NOT NULL DEFAULT 0`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "must_change_password"`);
  }
}
