import { Entity, Column, Index } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('complaints')
@Index('IDX_complaints_society_status', ['societyId', 'status'])
export class Complaint extends BaseAuditEntity {
  @Column({ name: 'society_id', nullable: true })
  societyId: string | null;

  @Column({ name: 'tower_id', nullable: true })
  towerId: string | null;

  @Column({ name: 'flat_id', nullable: true })
  flatId: string | null;

  @Column({ name: 'resident_id' })
  residentId: string;

  @Column({ name: 'resident_name', nullable: true })
  residentName: string;

  @Column({ nullable: true })
  title: string | null;

  @Column()
  category: string;

  @Column()
  description: string;

  @Column({ nullable: true })
  location: string | null;

  @Column({ default: 'Normal' })
  priority: string; // Low | Normal | High | Critical

  @Column({ default: 'Submitted' })
  status: string; // Submitted | Under review | Assigned | In progress | Escalated | Resolved | Rejected | Closed

  @Column({ name: 'assigned_to_user_id', nullable: true })
  assignedToUserId: string | null;

  @Column({ name: 'escalation_level', default: 'Society' })
  escalationLevel: string; // Society | Organisation | Builder | Distributor | SAARK

  @Column({ name: 'resolution_notes', nullable: true })
  resolutionNotes: string;
}
