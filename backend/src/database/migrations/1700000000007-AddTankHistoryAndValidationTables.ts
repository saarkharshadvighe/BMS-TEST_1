import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTankHistoryAndValidationTables1700000000007 implements MigrationInterface {
  name = 'AddTankHistoryAndValidationTables1700000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tank_history" (
        "id" varchar PRIMARY KEY NOT NULL,
        "tank_id" varchar NOT NULL,
        "device_id" varchar NOT NULL,
        "sensor_slot" integer NOT NULL,
        "observed_at_utc" datetime NOT NULL,
        "water_level_pct" integer NOT NULL,
        "water_level_cm" integer,
        "estimated_liters" integer,
        "value1" integer NOT NULL,
        "quality" varchar NOT NULL DEFAULT ('VALID'),
        "observation_seq" integer NOT NULL,
        "profile_version" varchar NOT NULL DEFAULT ('saark-wlm-std@1.0.0')
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tank_history_tank_time" ON "tank_history" ("tank_id", "observed_at_utc")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tank_history_dev_slot_time" ON "tank_history" ("device_id", "sensor_slot", "observed_at_utc")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sensor_anomaly_events" (
        "id" varchar PRIMARY KEY NOT NULL,
        "tank_id" varchar NOT NULL,
        "device_id" varchar NOT NULL,
        "sensor_slot" integer NOT NULL,
        "detected_at_utc" datetime NOT NULL,
        "anomaly_type" varchar NOT NULL,
        "severity" varchar NOT NULL,
        "raw_value1" integer,
        "raw_pct" integer,
        "accepted_pct" integer,
        "reason" text,
        "observation_seq" integer NOT NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_sensor_anomaly_dev_slot_time" ON "sensor_anomaly_events" ("device_id", "sensor_slot", "detected_at_utc")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_sensor_anomaly_dev_slot_time"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sensor_anomaly_events"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tank_history_dev_slot_time"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tank_history_tank_time"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tank_history"`);
  }
}
