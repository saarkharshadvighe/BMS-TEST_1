import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('sensor_learning_profiles')
@Index('uq_sensor_learning_identity', ['gatewayId', 'deviceId', 'sensorSlot', 'tankId'], { unique: true })
export class SensorLearningProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'gateway_id' })
  gatewayId: string;

  @Column({ name: 'device_id' })
  deviceId: string;

  @Column({ name: 'sensor_slot', type: 'integer' })
  sensorSlot: number;

  @Column({ name: 'tank_id' })
  tankId: string;

  @Column({ name: 'learning_state', default: 'NOT_LEARNED' })
  learningState: string;

  @Column({ name: 'relearning_required', type: 'boolean', default: false })
  relearningRequired: boolean;

  @Column({ name: 'learning_started_at_utc', type: 'datetime', nullable: true })
  learningStartedAtUtc: Date | null;

  @Column({ name: 'learning_completed_at_utc', type: 'datetime', nullable: true })
  learningCompletedAtUtc: Date | null;

  @Column({ name: 'offline_since_utc', type: 'datetime', nullable: true })
  offlineSinceUtc: Date | null;

  @Column({ name: 'profile_version', type: 'integer', default: 1 })
  profileVersion: number;

  @Column({ name: 'profile_json', type: 'text', nullable: true })
  profileJson: string | null;

  @Column({ name: 'updated_at_utc', type: 'datetime' })
  updatedAtUtc: Date;
}
