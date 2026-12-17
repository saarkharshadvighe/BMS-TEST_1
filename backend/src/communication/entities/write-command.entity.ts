import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('write_commands')
@Index('idx_write_commands_device_created', ['deviceId', 'createdAt'])
@Index('idx_write_commands_idempotency', ['deviceId', 'registerAddress', 'idempotencyKey'])
export class WriteCommand {
  @PrimaryColumn({ name: 'command_id', type: 'varchar', length: 64 })
  commandId: string;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 128, nullable: true })
  idempotencyKey: string | null;

  @Column({ name: 'user_id', type: 'varchar', length: 64, nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  username: string | null;

  @Column({ name: 'device_id', type: 'varchar', length: 64 })
  deviceId: string;

  @Column({ name: 'gateway_id', type: 'varchar', length: 128 })
  gatewayId: string;

  @Column({ name: 'bus_id', type: 'varchar', length: 128 })
  busId: string;

  @Column({ name: 'slave_id', type: 'integer' })
  slaveId: number;

  @Column({ name: 'register_address', type: 'integer' })
  registerAddress: number;

  @Column({ name: 'requested_value', type: 'integer' })
  requestedValue: number;

  @Column({ name: 'previous_confirmed_value', type: 'integer', nullable: true })
  previousConfirmedValue: number | null;

  @Column({ name: 'actual_observed_value', type: 'integer', nullable: true })
  actualObservedValue: number | null;

  @Column({ name: 'expected_state_revision', type: 'integer', nullable: true })
  expectedStateRevision: number | null;

  @Column({ type: 'varchar', length: 40 })
  state: string;

  @Column({ name: 'state_uncertainty', type: 'boolean', default: false })
  stateUncertainty: boolean;

  @Column({ name: 'persistence_status', type: 'varchar', length: 32, default: 'not_applicable' })
  persistenceStatus: string;

  @Column({ name: 'persistence_error', type: 'text', nullable: true })
  persistenceError: string | null;

  @Column({ name: 'state_revision', type: 'integer', nullable: true })
  stateRevision: number | null;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ name: 'created_at', type: 'varchar', length: 40 })
  createdAt: string;

  @Column({ name: 'updated_at', type: 'varchar', length: 40 })
  updatedAt: string;

  @Column({ name: 'completed_at', type: 'varchar', length: 40, nullable: true })
  completedAt: string | null;

  @Column({ name: 'idempotency_expires_at', type: 'varchar', length: 40, nullable: true })
  idempotencyExpiresAt: string | null;

  @Column({ name: 'audit_trail', type: 'simple-json', nullable: true })
  auditTrail: Array<{ state: string; at: string; monotonicMs: number; detail?: string }> | null;
}
