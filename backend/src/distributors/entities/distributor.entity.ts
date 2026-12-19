import { Entity, Column, OneToMany } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Organisation } from '../../organisations/entities/organisation.entity';

@Entity('distributors')
export class Distributor extends BaseAuditEntity {
  @Column({ unique: true })
  name: string;

  @Column({ name: 'bms_display_name', nullable: true })
  bmsDisplayName: string | null;

  @Column({ name: 'owner_name' })
  ownerName: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  pincode: string;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  state: string;

  @Column({ name: 'logo_url', nullable: true })
  logoUrl: string;

  @Column({ nullable: true, default: 'saark-navy' })
  theme: string;

  @Column({ name: 'other_theme_url', nullable: true })
  otherThemeUrl: string;

  @Column({ name: 'primary_color', nullable: true, default: '#0F172A' })
  primaryColor: string;

  @Column({ name: 'secondary_color', nullable: true, default: '#0D9488' })
  secondaryColor: string;

  @Column({ nullable: true })
  website: string;

  @Column({ name: 'contact_admin', nullable: true })
  contactAdmin: string;

  @Column({ name: 'contact_support', nullable: true })
  contactSupport: string;

  @Column({ name: 'contact_email', nullable: true })
  contactEmail: string;

  @Column({ name: 'organisations_limit', type: 'integer', default: 10 })
  organisationsLimit: number;

  @Column({ name: 'allow_join_requests', default: true })
  allowJoinRequests: boolean;

  @OneToMany(() => Organisation, (org) => org.distributor)
  organisations: Organisation[];
}
