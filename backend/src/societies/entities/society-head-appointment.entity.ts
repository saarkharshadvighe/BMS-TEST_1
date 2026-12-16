import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('society_head_appointments')
export class SocietyHeadAppointment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'society_id' }) societyId: string;
  @Column({ name: 'user_id' }) userId: string;
  @Column({ name: 'invitation_id', nullable: true }) invitationId: string | null;
  @Column({ default: 'Active' }) status: string;
  @Column({ name: 'appointed_by_user_id' }) appointedByUserId: string;
  @Column({ name: 'appointed_at', default: () => 'CURRENT_TIMESTAMP' }) appointedAt: Date;
  @Column({ name: 'revoked_by_user_id', nullable: true }) revokedByUserId: string | null;
  @Column({ name: 'revoked_at', nullable: true }) revokedAt: Date | null;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
}
