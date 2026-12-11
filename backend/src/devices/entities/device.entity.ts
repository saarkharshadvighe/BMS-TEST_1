import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Tower } from '../../towers/entities/tower.entity';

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

  @Column({ name: 'flat_id', nullable: true })
  flatId: string | null;

  @Column({ name: 'location_label', nullable: true })
  locationLabel: string | null;

  @Column({ name: 'slave_address' })
  slaveAddress: string;

  @Column({ name: 'fetching_interval', type: 'integer' })
  fetchingInterval: number;

  @Column({ name: 'fetching_interval_unit', default: 'seconds' })
  fetchingIntervalUnit: string;

  @Column({ name: 'data_address' })
  dataAddress: string;

  @Column({ name: 'register_count', type: 'integer' })
  registerCount: number;

  @Column({ nullable: true })
  description: string;

  @Column({ name: 'config_status', default: 'Configured' })
  configStatus: string;

  @Column({ name: 'connection_status', default: 'Not Connected' })
  connectionStatus: string;
}
