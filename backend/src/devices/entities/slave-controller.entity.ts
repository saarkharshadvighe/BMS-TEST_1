import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('slave_controllers')
export class SlaveController extends BaseAuditEntity {
  @Column({ name: 'mac_address' })
  macAddress: string;

  @Column()
  address: string;

  @Column({ nullable: true })
  name: string;

  @Column({ default: 'Not Connected' })
  status: string;
}
