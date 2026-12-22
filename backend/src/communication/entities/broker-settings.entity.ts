import { Entity, PrimaryGeneratedColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity('broker_settings')
export class BrokerSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'mqtt_host', default: 'network.saark.in' })
  mqttHost: string;

  @Column({ name: 'mqtt_port', type: 'integer', default: 1884 })
  mqttPort: number;

  @Column({ name: 'keep_alive_seconds', type: 'integer', default: 60 })
  keepAliveSeconds: number;

  @Column({ name: 'root_topic', default: '' })
  rootTopic: string;

  @Column({ name: 'wire_addressing_mode', default: 'zero-based' })
  wireAddressingMode: string;

  @Column({ name: 'raw_modbus_diag_enabled', default: false })
  rawModbusDiagEnabled: boolean;

  @Column({ name: 'raw_modbus_topic_filter', default: '+/MODBUS/#' })
  rawModbusTopicFilter: string;

  @Column({ name: 'client_id', default: 'SAARK_PLATFORM_21D3599C' })
  clientId: string;

  @Column({ name: 'auto_connect_enabled', type: 'boolean', nullable: true, default: null })
  autoConnectEnabled: boolean | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
