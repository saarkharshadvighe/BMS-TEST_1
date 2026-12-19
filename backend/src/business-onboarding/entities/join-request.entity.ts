import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('join_requests')
export class JoinRequest extends BaseAuditEntity {
  @Column({ name: 'distributor_id' })
  distributorId: string;

  @Column({ name: 'business_type' })
  businessType: 'ORGANISATION' | 'BUILDER';

  @Column({ name: 'business_name' })
  businessName: string;

  @Column({ name: 'business_email' })
  businessEmail: string;

  @Column({ name: 'business_phone' })
  businessPhone: string;

  @Column()
  city: string;

  @Column()
  state: string;

  @Column({ nullable: true })
  address: string | null;

  @Column({ nullable: true })
  gstin: string | null;

  @Column({ nullable: true })
  rera: string | null;

  @Column({ name: 'applicant_name' })
  applicantName: string;

  @Column({ name: 'applicant_email' })
  applicantEmail: string;

  @Column({ name: 'applicant_phone' })
  applicantPhone: string;

  @Column({ nullable: true })
  designation: string | null;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Column({ default: 'PENDING' })
  status: 'PENDING' | 'APPROVED' | 'REJECTED';

  @Column({ name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'decided_at', nullable: true })
  decidedAt: Date | null;

  @Column({ name: 'decided_by_user_id', nullable: true })
  decidedByUserId: string | null;

  @Column({ name: 'created_business_id', nullable: true })
  createdBusinessId: string | null;
}
