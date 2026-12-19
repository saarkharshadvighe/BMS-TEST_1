import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('builders')
export class Builder extends BaseAuditEntity {
  @Column()
  name: string;

  @Column({ nullable: true })
  code: string;

  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string | null;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string | null;

  @Column({ name: 'parent_builder_id', nullable: true })
  parentBuilderId: string | null;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  state: string;

  @Column({ nullable: true })
  contact: string;

  @Column({ nullable: true })
  email: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  gstin: string;

  @Column({ nullable: true })
  rera: string;
}
