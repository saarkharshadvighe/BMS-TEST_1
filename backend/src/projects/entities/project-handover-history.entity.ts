import { Entity, Column } from 'typeorm';

@Entity('project_handover_history')
export class ProjectHandoverHistory {
  @Column({ primary: true }) id: string;
  @Column({ name: 'handover_request_id' }) handoverRequestId: string;
  @Column({ name: 'entity_type' }) entityType: string;
  @Column({ name: 'entity_id' }) entityId: string;
  @Column({ name: 'before_owner_type', nullable: true }) beforeOwnerType: string | null;
  @Column({ name: 'before_owner_id', nullable: true }) beforeOwnerId: string | null;
  @Column({ name: 'after_owner_type', nullable: true }) afterOwnerType: string | null;
  @Column({ name: 'after_owner_id', nullable: true }) afterOwnerId: string | null;
  @Column({ name: 'changed_by_user_id' }) changedByUserId: string;
  @Column({ name: 'changed_at', default: () => 'CURRENT_TIMESTAMP' }) changedAt: Date;
  @Column({ name: 'audit_snapshot', type: 'text', nullable: true }) auditSnapshot: string | null;
}
