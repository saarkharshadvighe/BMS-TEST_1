import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('email_verification_codes')
export class EmailVerificationCode extends BaseAuditEntity {
  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'code_hash' })
  codeHash: string;

  @Column({ name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'integer', default: 0 })
  attempts: number;
}
