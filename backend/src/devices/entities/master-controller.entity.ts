import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('master_controllers')
export class MasterController extends BaseAuditEntity {
  @Column({ unique: true })
  address: string;

  @Column()
  name: string;

  @Column({ name: 'gateway_eui', nullable: true })
  gatewayEui: string;

  @Column({ default: 'Not Connected' })
  status: string;
}
