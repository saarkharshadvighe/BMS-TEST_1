import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
@Entity('maintenance_task_assignments')
export class MaintenanceTaskAssignment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'task_id' }) taskId: string;
  @Column({ name: 'staff_assignment_id' }) staffAssignmentId: string;
  @Column({ name: 'assigned_by_user_id' }) assignedByUserId: string;
  @Column({ name: 'assigned_at', default: () => 'CURRENT_TIMESTAMP' }) assignedAt: Date;
  @Column({ name: 'unassigned_at', nullable: true }) unassignedAt: Date | null;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
}
