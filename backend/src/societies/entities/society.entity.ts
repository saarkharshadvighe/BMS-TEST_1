import { Entity, Column, ManyToOne, OneToMany, JoinColumn, BeforeInsert } from 'typeorm';
import * as crypto from 'crypto';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { Organisation } from '../../organisations/entities/organisation.entity';
import { Tower } from '../../towers/entities/tower.entity';
import { Builder } from '../../builders/entities/builder.entity';

/** Resident-facing Society code, e.g. SOC-1A2B3C (same format as before). */
export function generateSocietyCode(): string {
  return `SOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

@Entity('societies')
export class Society extends BaseAuditEntity {
  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string | null;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string | null;

  @ManyToOne(() => Organisation, (org) => org.societies)
  @JoinColumn({ name: 'organisation_id' })
  organisation: Organisation;

  @Column({ name: 'builder_id', nullable: true })
  builderId: string | null;

  @ManyToOne(() => Builder, { nullable: true })
  @JoinColumn({ name: 'builder_id' })
  builder: Builder | null;

  @Column({ name: 'society_code', nullable: true, unique: true })
  societyCode: string;

  /** Every new Society gets its code on creation, so residents can use it
   * immediately (previously codes were only filled in at backend start). */
  @BeforeInsert()
  assignSocietyCode() {
    if (!this.societyCode) this.societyCode = generateSocietyCode();
  }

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
