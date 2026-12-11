import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('device_readings')
export class DeviceReading {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'device_id' })
  deviceId: string;

  @Column({ name: 'raw_payload', nullable: true })
  rawPayload: string;

  @Column({ type: 'float', nullable: true })
  value: number;

  @Column({ nullable: true })
  unit: string;

  @Column({ name: 'is_simulated', default: false })
  isSimulated: boolean;

  @CreateDateColumn({ name: 'recorded_at' })
  recordedAt: Date;
}
