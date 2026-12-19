import { Entity, Column, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Distributor } from '../../distributors/entities/distributor.entity';
import { Society } from '../../societies/entities/society.entity';

@Entity('organisations')
export class Organisation extends BaseAuditEntity {
  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string | null;

  @Column({ name: 'parent_organisation_id', nullable: true })
  parentOrganisationId: string | null;

  @ManyToOne(() => Distributor, (dist) => dist.organisations)
  @JoinColumn({ name: 'distributor_id' })
  distributor: Distributor;

  @ManyToOne(() => Organisation, (organisation) => organisation.subOrganisations, {
    nullable: true,
  })
  @JoinColumn({ name: 'parent_organisation_id' })
  parentOrganisation: Organisation | null;

  @OneToMany(() => Organisation, (organisation) => organisation.parentOrganisation)
  subOrganisations: Organisation[];

  @Column()
  name: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  pincode: string;

  @Column({ nullable: true })
  contact: string;

  @Column({ nullable: true })
  email: string;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  state: string;

  @Column({ nullable: true })
  gstin: string;

  @Column({ name: 'device_limit', type: 'integer', default: 100 })
  deviceLimit: number;

  @Column({ name: 'theme_url', nullable: true })
  themeUrl: string;

  @Column({ name: 'logo_url', nullable: true })
  logoUrl: string;

  @Column({ name: 'other_theme_url', nullable: true })
  otherThemeUrl: string;

  @Column({ name: 'primary_color', nullable: true })
  primaryColor: string;

  @Column({ name: 'secondary_color', nullable: true })
  secondaryColor: string;

  @Column({ name: 'is_paid', default: false })
  isPaid: boolean;

  @OneToMany(() => Society, (soc) => soc.organisation)
  societies: Society[];
}
