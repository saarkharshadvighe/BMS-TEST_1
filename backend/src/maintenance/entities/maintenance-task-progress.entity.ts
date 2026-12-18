import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('maintenance_task_progress')
export class MaintenanceTaskProgress {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'task_id' }) taskId: string;
  @Column() status: string;
  @Column({ name: 'progress_percent', type: 'integer', default: 0 }) progressPercent: number;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ name: 'changed_by_user_id' }) changedByUserId: string;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
}
