import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWriteCommandsTable1700000000003 implements MigrationInterface {
  name = 'AddWriteCommandsTable1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "write_commands" (
        "command_id" varchar(64) PRIMARY KEY NOT NULL,
        "idempotency_key" varchar(128),
        "user_id" varchar(64),
        "username" varchar(128),
        "device_id" varchar(64) NOT NULL,
        "gateway_id" varchar(128) NOT NULL,
        "bus_id" varchar(128) NOT NULL,
        "slave_id" integer NOT NULL,
        "register_address" integer NOT NULL,
        "requested_value" integer NOT NULL,
        "previous_confirmed_value" integer,
        "actual_observed_value" integer,
        "expected_state_revision" integer,
        "state" varchar(40) NOT NULL,
        "state_uncertainty" boolean NOT NULL DEFAULT (0),
        "persistence_status" varchar(32) NOT NULL DEFAULT ('not_applicable'),
        "persistence_error" text,
        "state_revision" integer,
        "failure_reason" text,
        "created_at" varchar(40) NOT NULL,
        "updated_at" varchar(40) NOT NULL,
        "completed_at" varchar(40),
        "idempotency_expires_at" varchar(40),
        "audit_trail" text
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_write_commands_device_created" ON "write_commands" ("device_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_write_commands_idempotency" ON "write_commands" ("device_id", "register_address", "idempotency_key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Non-destructive additive migration: preserve durable command audit history.
    void queryRunner;
  }
}
