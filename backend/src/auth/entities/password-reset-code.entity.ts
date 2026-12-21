import { Column, Entity, Index } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

/**
 * One-time password reset code (forgot password). Only the SHA-256 hash of the
 * 6-digit code is stored; it expires, allows a few attempts and is single use.
 */
@Entity('password_reset_codes')
@Index('IDX_password_reset_codes_user', ['userId'])
export class PasswordResetCode extends BaseAuditEntity {
  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'code_hash' })
  codeHash: string;

  @Column({ name: 'expires_at' })
  expiresAt: Date;

  @Column({ name: 'attempts', type: 'integer', default: 0 })
  attempts: number;

  @Column({ name: 'used_at', nullable: true })
  usedAt: Date | null;
}
