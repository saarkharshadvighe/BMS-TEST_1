import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDesiredRegisters1700000000001 implements MigrationInterface {
  name = 'AddDesiredRegisters1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tables = await queryRunner.query(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='devices'`,
    );
    if (!Array.isArray(tables) || tables.length === 0) {
      throw new Error('Incompatible database: missing "devices" table');
    }
    const cols: Array<{ name: string }> = await queryRunner.query(
      `PRAGMA table_info("devices")`,
    );
    const hasDesired = cols.some((c) => c.name === 'desired_registers');
    if (!hasDesired) {
      await queryRunner.query(
        `ALTER TABLE "devices" ADD COLUMN "desired_registers" text`,
      );
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Non-destructive rollback: SQLite additive column retained to preserve historical data
  }
}
