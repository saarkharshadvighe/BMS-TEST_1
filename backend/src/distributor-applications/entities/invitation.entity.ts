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

  @Column({ name: 'distributor_id' })
  distributorId: string;

  @Column({ name: 'company_name' })
  companyName: string;

  @Column({ default: 'DISTRIBUTOR_ADMIN' })
  role: string;

  @Column({ name: 'expires_at' })
  expiresAt: Date;

  @Column({ name: 'used_at', nullable: true })
  usedAt: Date | null;
}
