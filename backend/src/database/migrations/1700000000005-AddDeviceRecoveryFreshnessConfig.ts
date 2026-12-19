import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDeviceRecoveryFreshnessConfig1700000000005 implements MigrationInterface {
  name = 'AddDeviceRecoveryFreshnessConfig1700000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasTable = await queryRunner.hasTable('devices');
    if (!hasTable) return;

    const cols: Array<{ name: string; ddl: string }> = [
      { name: 'overall_command_deadline_ms', ddl: 'INTEGER' },
      { name: 'offline_failure_threshold', ddl: 'INTEGER' },
      { name: 'max_offline_recovery_interval_ms', ddl: 'INTEGER' },
      { name: 'offline_recovery_backoff_multiplier', ddl: 'INTEGER' },
      { name: 'data_stale_after_ms', ddl: 'INTEGER' },
      { name: 'recovery_success_threshold', ddl: 'INTEGER' },
      { name: 'timing_configuration_mode', ddl: 'TEXT' },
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

  public async down(_queryRunner: QueryRunner): Promise<void> {}
}
