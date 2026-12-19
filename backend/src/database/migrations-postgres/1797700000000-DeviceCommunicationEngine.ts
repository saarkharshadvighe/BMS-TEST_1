import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PostgreSQL equivalent of the SQLite migrations 1700000000003-1700000000006
 * (device communication engine: durable write commands and per-slave timing).
 * Additive only: it creates a table and nullable columns and never drops data.
 */
export class DeviceCommunicationEngine1797700000000 implements MigrationInterface {
  name = 'DeviceCommunicationEngine1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "write_commands" (
        "command_id" character varying(64) NOT NULL,
        "idempotency_key" character varying(128),
        "user_id" character varying(64),
        "username" character varying(128),
        "device_id" character varying(64) NOT NULL,
        "gateway_id" character varying(128) NOT NULL,
        "bus_id" character varying(128) NOT NULL,
        "slave_id" integer NOT NULL,
        "register_address" integer NOT NULL,
        "requested_value" integer NOT NULL,
        "previous_confirmed_value" integer,
        "actual_observed_value" integer,
        "expected_state_revision" integer,
        "state" character varying(40) NOT NULL,
        "state_uncertainty" boolean NOT NULL DEFAULT false,
        "persistence_status" character varying(32) NOT NULL DEFAULT 'not_applicable',
        "persistence_error" text,
        "state_revision" integer,
        "failure_reason" text,
        "created_at" character varying(40) NOT NULL,
        "updated_at" character varying(40) NOT NULL,
        "completed_at" character varying(40),
        "idempotency_expires_at" character varying(40),
        "audit_trail" text,
        CONSTRAINT "PK_write_commands_command_id" PRIMARY KEY ("command_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_write_commands_device_created" ON "write_commands" ("device_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_write_commands_idempotency" ON "write_commands" ("device_id", "register_address", "idempotency_key")`,
    );

    const integerColumns = [
      'poll_response_timeout_ms',
      'late_response_grace_ms',
      'polling_interval_ms',
      'offline_recovery_interval_ms',
      'manual_read_timeout_ms',
      'write_ack_timeout_ms',
      'write_verification_timeout_ms',
      'overall_command_deadline_ms',
      'offline_failure_threshold',
      'max_offline_recovery_interval_ms',
      'offline_recovery_backoff_multiplier',
      'data_stale_after_ms',
      'recovery_success_threshold',
    ];
    for (const col of integerColumns) {
      await queryRunner.query(`ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "${col}" integer`);
    }
    await queryRunner.query(
      `ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "timing_configuration_mode" character varying`,
    );
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Intentionally non-destructive: keep command audit history and device timing settings.
  }
}
