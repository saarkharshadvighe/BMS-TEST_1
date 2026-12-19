import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPerSlaveTimingColumns1700000000004 implements MigrationInterface {
  name = 'AddPerSlaveTimingColumns1700000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasTable = await queryRunner.hasTable('devices');
    if (!hasTable) return;

    const cols: Array<{ name: string; ddl: string }> = [
      { name: 'poll_response_timeout_ms', ddl: 'INTEGER' },
      { name: 'late_response_grace_ms', ddl: 'INTEGER' },
      { name: 'polling_interval_ms', ddl: 'INTEGER' },
      { name: 'offline_recovery_interval_ms', ddl: 'INTEGER' },
      { name: 'manual_read_timeout_ms', ddl: 'INTEGER' },
      { name: 'write_ack_timeout_ms', ddl: 'INTEGER' },
      { name: 'write_verification_timeout_ms', ddl: 'INTEGER' },
    ];

    const tableInfo = (await queryRunner.query(`PRAGMA table_info('devices')`)) as Array<{
      name: string;
    }>;
    const existing = new Set(tableInfo.map((c) => c.name));

    for (const c of cols) {
      if (!existing.has(c.name)) {
        await queryRunner.query(`ALTER TABLE "devices" ADD COLUMN "${c.name}" ${c.ddl}`);
      }
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // SQLite preserves columns cleanly without destructive table rebuilds
  }
}
