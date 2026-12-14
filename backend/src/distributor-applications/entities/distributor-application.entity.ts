import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('distributor_applications')
export class DistributorApplication extends BaseAuditEntity {
  @Column({ name: 'reference_number', unique: true })
  referenceNumber: string;

  @Column({ name: 'company_name' })
  companyName: string;

  @Column({ name: 'business_type', nullable: true })
  businessType: string;

  @Column({ name: 'registration_number', nullable: true })
  registrationNumber: string;

  @Column({ name: 'gst_number', nullable: true })
  gstNumber: string;

  @Column({ nullable: true })
  website: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  city: string;

  @Column({ nullable: true })
  state: string;

  @Column({ name: 'pin_code', nullable: true })
  pinCode: string;

  @Column({ name: 'contact_name' })
  contactName: string;

  @Column({ nullable: true })
  designation: string;

  @Column({ name: 'contact_email' })
  contactEmail: string;

  @Column({ name: 'contact_mobile' })
  contactMobile: string;

  @Column({ name: 'operating_region' })
  operatingRegion: string;

  @Column({ nullable: true })
  experience: string;

  @Column({ name: 'nature_of_business', nullable: true })
  natureOfBusiness: string;

  @Column({ nullable: true })
  reason: string;

  @Column({ default: 'Submitted' })
  status: string; // Draft | Submitted | Under Review | Additional Information Required | Approved | Rejected

  @Column({ name: 'admin_remarks', nullable: true })
  adminRemarks: string;

  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string | null;
}
