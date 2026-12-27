import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAdminRegisterHistory1700000000011 implements MigrationInterface {
  name = 'AddAdminRegisterHistory1700000000011';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_register_history" (
        "id" varchar PRIMARY KEY NOT NULL,
        "device_id" varchar NOT NULL,
        "tank_id" varchar NOT NULL,
        "sensor_slot" integer NOT NULL,
        "observed_at_utc" datetime NOT NULL,
        "value1" integer,
        "fault" integer,
        "connect" integer,
        "distance_cm" integer,
        "water_level_cm" integer,
        "water_level_pct" integer,
        "is_valid" boolean NOT NULL DEFAULT (1),
        "quality" varchar NOT NULL DEFAULT ('VALID'),
        "rejection_reason" text,
        "observation_seq" integer NOT NULL DEFAULT (0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_arh_time" ON "admin_register_history" ("observed_at_utc")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_arh_dev_slot_time" ON "admin_register_history" ("device_id", "sensor_slot", "observed_at_utc")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_arh_valid_time" ON "admin_register_history" ("is_valid", "observed_at_utc")`,
    );

    // Backfill existing validated tank_history rows into admin_register_history (if table exists & empty)
    const hasTankHistory = await queryRunner.query(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='tank_history'`,
    );
    if (hasTankHistory.length > 0) {
      await queryRunner.query(`
        INSERT OR IGNORE INTO "admin_register_history" (
          "id", "device_id", "tank_id", "sensor_slot", "observed_at_utc",
          "value1", "fault", "connect", "distance_cm", "water_level_cm", "water_level_pct",
          "is_valid", "quality", "rejection_reason", "observation_seq"
        )
        SELECT
          'th-' || "id", "device_id", "tank_id", "sensor_slot", "observed_at_utc",
          "value1", NULL, NULL, NULL, "water_level_cm", "water_level_pct",
          1, COALESCE("quality", 'VALID'), NULL, COALESCE("observation_seq", 0)
        FROM "tank_history"
      `);
    }

    // Backfill existing sensor_anomaly_events rows as invalid records
    const hasAnomalies = await queryRunner.query(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='sensor_anomaly_events'`,
    );
    if (hasAnomalies.length > 0) {
      await queryRunner.query(`
        INSERT OR IGNORE INTO "admin_register_history" (
          "id", "device_id", "tank_id", "sensor_slot", "observed_at_utc",
          "value1", "fault", "connect", "distance_cm", "water_level_cm", "water_level_pct",
          "is_valid", "quality", "rejection_reason", "observation_seq"
        )
        SELECT
          'sa-' || "id", "device_id", "tank_id", "sensor_slot", "detected_at_utc",
          "raw_value1", NULL, NULL, NULL, NULL, "raw_pct",
          0, COALESCE("anomaly_type", 'INVALID'), "reason", COALESCE("observation_seq", 0)
        FROM "sensor_anomaly_events"
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_arh_valid_time"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_arh_dev_slot_time"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_arh_time"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "admin_register_history"`);
  }
}
