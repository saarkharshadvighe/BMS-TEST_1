import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('society_notices')
export class SocietyNotice {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'society_id' }) societyId: string;
  @Column({ name: 'author_user_id' }) authorUserId: string;
  @Column() title: string;
  @Column({ type: 'text' }) body: string;
  @Column({ default: 'Draft' }) status: string;
  @Column({ name: 'published_at', nullable: true }) publishedAt: Date | null;
  @Column({ name: 'expires_at', nullable: true }) expiresAt: Date | null;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
  @Column({ name: 'updated_at', default: () => 'CURRENT_TIMESTAMP' }) updatedAt: Date;
  @Column({ name: 'deleted_at', nullable: true }) deletedAt: Date | null;
}
