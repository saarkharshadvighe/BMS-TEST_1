import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('resident_memberships')
export class ResidentMembership extends BaseAuditEntity {
  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'society_id' })
  societyId: string;

  @Column({ name: 'tower_id' })
  towerId: string;

  @Column({ name: 'flat_id' })
  flatId: string;

  @Column({ name: 'floor_number', type: 'integer' })
  floorNumber: number;

  @Column({ name: 'flat_number' })
  flatNumber: string;

  @Column({ name: 'resident_type', default: 'Owner' })
  residentType: string; // Owner | Tenant | Family Member

  @Column({ name: 'email_verified', default: false })
  emailVerified: boolean;

  @Column({ name: 'verification_code_hash', nullable: true })
  verificationCodeHash: string | null;

  @Column({ name: 'verification_expires_at', nullable: true })
  verificationExpiresAt: Date | null;

  @Column({ default: 'Pending Verification' })
  status: string; // Pending Verification | Pending Approval | Approved | Rejected

  @Column({ name: 'approved_by', nullable: true })
  approvedBy: string | null;

  @Column({ name: 'approved_at', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;
}
