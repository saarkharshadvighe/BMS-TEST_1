import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('tank_history')
@Index('idx_tank_history_tank_time', ['tankId', 'observedAtUtc'])
@Index('idx_tank_history_dev_slot_time', ['deviceId', 'sensorSlot', 'observedAtUtc'])
@Index('uq_tank_history_tank_minute', ['tankId', 'minuteBucket'], { unique: true })
export class TankHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tank_id' })
  tankId: string;

  @Column({ name: 'device_id' })
  deviceId: string;

  @Column({ name: 'sensor_slot', type: 'integer' })
  sensorSlot: number;

  @Column({ name: 'observed_at_utc', type: 'datetime' })
  observedAtUtc: Date;

  @Column({ name: 'minute_bucket', type: 'varchar', nullable: true })
  minuteBucket: string | null;

  @Column({ name: 'water_level_pct', type: 'integer' })
  waterLevelPct: number;

  @Column({ name: 'water_level_cm', type: 'integer', nullable: true })
  waterLevelCm: number | null;

  @Column({ name: 'estimated_liters', type: 'integer', nullable: true })
  estimatedLiters: number | null;

  @Column({ name: 'value1', type: 'integer' })
  value1: number;

  @Column({ default: 'VALID' })
  quality: string;

  @Column({ name: 'observation_seq', type: 'integer' })
  observationSeq: number;

  @Column({ name: 'profile_version', default: 'saark-wlm-std@1.0.0' })
  profileVersion: string;
}
