import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('invitations')
export class Invitation extends BaseAuditEntity {
  @Column({ name: 'token_hash', unique: true })
  tokenHash: string;

  @Column()
  email: string;

  @Column({ nullable: true })
  mobile: string;

  @Column({ nullable: true })
  designation: string;

  @Column({ name: 'email_send_status', nullable: true })
  emailSendStatus: string | null;

  @Column({ name: 'last_sent_at', nullable: true })
  lastSentAt: Date | null;

  @Column({ name: 'is_replacement', type: 'boolean', default: false })
  isReplacement: boolean;

  @Column({ name: 'distributor_id' })
  distributorId: string;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string | null;

  @Column({ name: 'builder_id', nullable: true })
  builderId: string | null;
  @Column({ name: 'society_id', nullable: true })
  societyId: string | null;

  @Column({ name: 'company_name' })
  companyName: string;

  @Column({ default: 'DISTRIBUTOR_ADMIN' })
  role: string;

  @Column({ name: 'expires_at' })
  expiresAt: Date;

  @Column({ name: 'used_at', nullable: true })
  usedAt: Date | null;

  @Column({ default: 'Pending' })
  status: string;

  @Column({ name: 'accepted_at', nullable: true })
  acceptedAt: Date | null;

  @Column({ name: 'revoked_at', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'expired_at', nullable: true })
  expiredAt: Date | null;

  @Column({ name: 'state_changed_at', nullable: true })
  stateChangedAt: Date | null;

  @Column({ name: 'revoked_by_user_id', nullable: true })
  revokedByUserId: string | null;
}
