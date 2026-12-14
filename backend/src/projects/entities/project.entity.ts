import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('projects')
export class Project extends BaseAuditEntity {
  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column({ nullable: true })
  description: string;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string | null;

  @Column({ name: 'builder_id', nullable: true })
  builderId: string | null;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  state: string;

  @Column({ name: 'pin_code', nullable: true })
  pinCode: string;

  @Column({ default: 'Active' })
  status: string;
}
