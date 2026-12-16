import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('maintenance_task_completions')
export class MaintenanceTaskCompletion {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'task_id' }) taskId: string;
  @Column({ name: 'completed_by_user_id' }) completedByUserId: string;
  @Column({ name: 'completed_at', default: () => 'CURRENT_TIMESTAMP' }) completedAt: Date;
  @Column({ name: 'verification_status', default: 'Pending' }) verificationStatus: string;
  @Column({ name: 'verified_by_user_id', nullable: true }) verifiedByUserId: string | null;
  @Column({ name: 'verified_at', nullable: true }) verifiedAt: Date | null;
  @Column({ type: 'text', nullable: true }) notes: string | null;
}
