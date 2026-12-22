import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLearningProfilesAndMinuteBucket1700000000008 implements MigrationInterface {
  name = 'AddLearningProfilesAndMinuteBucket1700000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add minute_bucket column to tank_history if not present
    const cols: Array<{ name: string }> = await queryRunner.query(`PRAGMA table_info("tank_history")`);
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('minute_bucket')) {
      await queryRunner.query(`ALTER TABLE "tank_history" ADD COLUMN "minute_bucket" varchar`);
      // Backfill existing rows with unique minute buckets derived from observed_at_utc + rowid fallback if duplicates exist
      await queryRunner.query(`
        UPDATE "tank_history"
        SET "minute_bucket" = strftime('%Y-%m-%d %H:%M', datetime("observed_at_utc", '+330 minutes'))
        WHERE "minute_bucket" IS NULL
      `);
      // Deduplicate any pre-existing rows in the same tank+minute_bucket keeping latest observed_at_utc
      await queryRunner.query(`
        DELETE FROM "tank_history"
        WHERE "rowid" NOT IN (
          SELECT MAX("rowid") FROM "tank_history" GROUP BY "tank_id", "minute_bucket"
        )
      `);
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_tank_history_tank_minute" ON "tank_history" ("tank_id", "minute_bucket")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sensor_learning_profiles" (
        "id" varchar PRIMARY KEY NOT NULL,
        "gateway_id" varchar NOT NULL,
        "device_id" varchar NOT NULL,
        "sensor_slot" integer NOT NULL,
        "tank_id" varchar NOT NULL,
        "learning_state" varchar NOT NULL DEFAULT ('NOT_LEARNED'),
        "relearning_required" integer NOT NULL DEFAULT (0),
        "learning_started_at_utc" datetime,
        "learning_completed_at_utc" datetime,
        "offline_since_utc" datetime,
        "profile_version" integer NOT NULL DEFAULT (1),
        "profile_json" text,
        "updated_at_utc" datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_sensor_learning_identity" ON "sensor_learning_profiles" ("gateway_id", "device_id", "sensor_slot", "tank_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "uq_sensor_learning_identity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "sensor_learning_profiles"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "uq_tank_history_tank_minute"`);
  }
}
