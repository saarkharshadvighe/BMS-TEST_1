import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Tower } from '../../towers/entities/tower.entity';

export type SensorType = 'Ultrasonic' | 'Hydrostatic' | 'Float';

export interface TankSensorSettings {
  tankHeightCm: number;
  lowerLevel: number;
  upperLevel: number;
  sensorToTankHeightCm: number;
  relayControlMode: number;
  sensorTypeCode: number;
  sensorMaxLimitCm: number;
}

export interface SensorSlotConfig {
  slotNumber: number;
  connected: boolean;
  sensorType: SensorType | null;
  tankName: string;
  capacityLiters: number | null;
  settings?: TankSensorSettings;
}

export interface CustomRegisterDef {
  address: number;
  name: string;
  group: string;
  unit?: string;
  access?: 'rw' | 'ro';
  dataType?: 'uint16' | 'int16';
  note?: string;
}

@Entity('devices')
export class Device extends BaseAuditEntity {
  @Column({ name: 'tower_id' })
  towerId: string;

  @ManyToOne(() => Tower, (tower) => tower.devices)
  @JoinColumn({ name: 'tower_id' })
  tower: Tower;

  @Column()
  name: string;

  @Column({ name: 'device_type', nullable: true })
  deviceType: string;

  @Column({ name: 'mac_address', nullable: true })
  macAddress: string;

  @Column({ name: 'master_address', nullable: true })
  masterAddress: string;

  @Column({ name: 'topic_device_id', nullable: true })
  topicDeviceId: string;

  @Column({ name: 'flat_id', nullable: true })
  flatId: string | null;

  @Column({ name: 'location_label', nullable: true })
  locationLabel: string | null;

  @Column({ name: 'slave_address' })
  slaveAddress: string;

  @Column({ name: 'fetching_interval', type: 'integer' })
  fetchingInterval: number;

  @Column({ name: 'fetching_interval_unit', default: 'milliseconds' })
  fetchingIntervalUnit: string;

  @Column({ name: 'data_address' })
  dataAddress: string;

  @Column({ name: 'register_count', type: 'integer' })
  registerCount: number;

  @Column({ type: 'integer', default: 9600 })
  baudrate: number;

  @Column({ name: 'data_bits', type: 'integer', default: 8 })
  dataBits: number;

  @Column({ type: 'integer', default: 0 })
  parity: number;

  @Column({ name: 'stop_bits', type: 'integer', default: 1 })
  stopBits: number;

  @Column({ name: 'auto_polling', default: true })
  autoPolling: boolean;

  @Column({ nullable: true })
  description: string;

  @Column({ name: 'config_status', default: 'Configured' })
  configStatus: string;

  @Column({ name: 'connection_status', default: 'Not Connected' })
  connectionStatus: string;

  @Column({ name: 'sensor_slots', type: 'simple-json', nullable: true })
  sensorSlots: SensorSlotConfig[] | null;

  @Column({ name: 'holding_registers', type: 'simple-json', nullable: true })
  holdingRegisters: number[] | null;

  @Column({ name: 'custom_register_bank', type: 'simple-json', nullable: true })
  customRegisterBank: CustomRegisterDef[] | null;

  @Column({ name: 'desired_registers', type: 'simple-json', nullable: true })
  desiredRegisters: Record<string, number> | null;

  @Column({ name: 'config_generation', type: 'integer', default: 1 })
  configGeneration: number;

  @Column({ name: 'persistence_revision', type: 'integer', default: 0 })
  persistenceRevision: number;

  @Column({ name: 'poll_response_timeout_ms', type: 'integer', nullable: true })
  pollResponseTimeoutMs: number | null;

  @Column({ name: 'late_response_grace_ms', type: 'integer', nullable: true })
  lateResponseGraceMs: number | null;

  @Column({ name: 'polling_interval_ms', type: 'integer', nullable: true })
  pollingIntervalMs: number | null;

  @Column({ name: 'offline_recovery_interval_ms', type: 'integer', nullable: true })
  offlineRecoveryIntervalMs: number | null;

  @Column({ name: 'manual_read_timeout_ms', type: 'integer', nullable: true })
  manualReadTimeoutMs: number | null;

  @Column({ name: 'write_ack_timeout_ms', type: 'integer', nullable: true })
  writeAckTimeoutMs: number | null;

  @Column({ name: 'write_verification_timeout_ms', type: 'integer', nullable: true })
  writeVerificationTimeoutMs: number | null;

  @Column({ name: 'overall_command_deadline_ms', type: 'integer', nullable: true })
  overallCommandDeadlineMs: number | null;

  @Column({ name: 'offline_failure_threshold', type: 'integer', nullable: true })
  offlineFailureThreshold: number | null;

  @Column({ name: 'max_offline_recovery_interval_ms', type: 'integer', nullable: true })
  maxOfflineRecoveryIntervalMs: number | null;

  @Column({ name: 'offline_recovery_backoff_multiplier', type: 'integer', nullable: true })
  offlineRecoveryBackoffMultiplier: number | null;

  @Column({ name: 'data_stale_after_ms', type: 'integer', nullable: true })
  dataStaleAfterMs: number | null;

  @Column({ name: 'recovery_success_threshold', type: 'integer', nullable: true })
  recoverySuccessThreshold: number | null;

  @Column({ name: 'timing_configuration_mode', nullable: true })
  timingConfigurationMode: 'inherited' | 'master' | 'custom' | null;
}
