import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('admin_register_history')
@Index('idx_arh_time', ['observedAtUtc'])
@Index('idx_arh_dev_slot_time', ['deviceId', 'sensorSlot', 'observedAtUtc'])
@Index('idx_arh_valid_time', ['isValid', 'observedAtUtc'])
export class AdminRegisterHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'device_id' })
  deviceId: string;

  @Column({ name: 'tank_id' })
  tankId: string;

  @Column({ name: 'sensor_slot', type: 'integer' })
  sensorSlot: number;

  @Column({ name: 'observed_at_utc', type: 'datetime' })
  observedAtUtc: Date;

  @Column({ name: 'value1', type: 'integer', nullable: true })
  value1: number | null;

  @Column({ name: 'fault', type: 'integer', nullable: true })
  fault: number | null;

  @Column({ name: 'connect', type: 'integer', nullable: true })
  connect: number | null;

  @Column({ name: 'distance_cm', type: 'integer', nullable: true })
  distanceCm: number | null;

  @Column({ name: 'water_level_cm', type: 'integer', nullable: true })
  waterLevelCm: number | null;

  @Column({ name: 'water_level_pct', type: 'integer', nullable: true })
  waterLevelPct: number | null;

  @Column({ name: 'is_valid', type: 'boolean', default: true })
  isValid: boolean;

  @Column({ default: 'VALID' })
  quality: string;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'observation_seq', type: 'integer', default: 0 })
  observationSeq: number;
}
