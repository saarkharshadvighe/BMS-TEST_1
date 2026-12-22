import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBrokerAutoConnectEnabled1700000000009 implements MigrationInterface {
  name = 'AddBrokerAutoConnectEnabled1700000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cols: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("broker_settings")`);
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('auto_connect_enabled')) {
      await queryRunner.query(
        `ALTER TABLE "broker_settings" ADD COLUMN "auto_connect_enabled" boolean`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // SQLite column drop skipped for backward compatibility
  }
}
