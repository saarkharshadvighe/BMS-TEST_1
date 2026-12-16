import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
@Entity('maintenance_tasks')
export class MaintenanceTask extends BaseAuditEntity {
  @Column({ name: 'society_id' }) societyId: string;
  @Column({ name: 'tower_id', nullable: true }) towerId: string | null;
  @Column({ name: 'flat_id', nullable: true }) flatId: string | null;
  @Column({ name: 'device_id', nullable: true }) deviceId: string | null;
  @Column() title: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ default: 'Normal' }) priority: string;
  @Column({ default: 'Open' }) status: string;
  @Column({ name: 'progress_percent', type: 'integer', default: 0 }) progressPercent: number;
  @Column({ name: 'due_at', nullable: true }) dueAt: Date | null;
}
