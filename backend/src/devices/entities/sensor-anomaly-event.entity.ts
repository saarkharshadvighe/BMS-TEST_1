import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('sensor_anomaly_events')
@Index('idx_sensor_anomaly_dev_slot_time', ['deviceId', 'sensorSlot', 'detectedAtUtc'])
export class SensorAnomalyEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tank_id' })
  tankId: string;

  @Column({ name: 'device_id' })
  deviceId: string;

  @Column({ name: 'sensor_slot', type: 'integer' })
  sensorSlot: number;

  @Column({ name: 'detected_at_utc', type: 'datetime' })
  detectedAtUtc: Date;

  @Column({ name: 'anomaly_type' })
  anomalyType: string;

  @Column()
  severity: string;

  @Column({ name: 'raw_value1', type: 'integer', nullable: true })
  rawValue1: number | null;

  @Column({ name: 'raw_pct', type: 'integer', nullable: true })
  rawPct: number | null;

  @Column({ name: 'accepted_pct', type: 'integer', nullable: true })
  acceptedPct: number | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'observation_seq', type: 'integer' })
  observationSeq: number;
}
