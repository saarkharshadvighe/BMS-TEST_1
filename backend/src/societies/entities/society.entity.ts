import { Entity, Column, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Organisation } from '../../organisations/entities/organisation.entity';
import { Tower } from '../../towers/entities/tower.entity';

@Entity('societies')
export class Society extends BaseAuditEntity {
  @Column({ name: 'distributor_id' })
  distributorId: string;

  @Column({ name: 'organisation_id' })
  organisationId: string;

  @ManyToOne(() => Organisation, (org) => org.societies)
  @JoinColumn({ name: 'organisation_id' })
  organisation: Organisation;

  @Column({ name: 'society_code', nullable: true, unique: true })
  societyCode: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  city: string;

  @Column({ name: 'postal_code', nullable: true })
  postalCode: string;

  @Column({ name: 'contact_number', nullable: true })
  contactNumber: string;

  @Column({ nullable: true })
  email: string;

  @Column({ name: 'head_name', nullable: true })
  headName: string;

  @OneToMany(() => Tower, (tower) => tower.society)
  towers: Tower[];
}
