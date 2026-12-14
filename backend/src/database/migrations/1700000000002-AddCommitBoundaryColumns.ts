import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCommitBoundaryColumns1700000000002 implements MigrationInterface {
  name = 'AddCommitBoundaryColumns1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cols: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("devices")`);
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('config_generation')) {
      await queryRunner.query(
        `ALTER TABLE "devices" ADD COLUMN "config_generation" integer NOT NULL DEFAULT 1`,
      );
    }
    if (!names.has('persistence_revision')) {
      await queryRunner.query(
        `ALTER TABLE "devices" ADD COLUMN "persistence_revision" integer NOT NULL DEFAULT 0`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Non-destructive additive migration: SQLite drop-column avoided to preserve data.
    void queryRunner;
  }
}
