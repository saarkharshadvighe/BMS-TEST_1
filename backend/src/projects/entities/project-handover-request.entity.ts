import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';

@Entity('project_handover_requests')
export class ProjectHandoverRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'created_at', default: () => 'CURRENT_TIMESTAMP' }) createdAt: Date;
  @Column({ name: 'updated_at', default: () => 'CURRENT_TIMESTAMP' }) updatedAt: Date;
  @Column({ name: 'created_by', nullable: true }) createdBy: string | null;
  @Column({ name: 'updated_by', nullable: true }) updatedBy: string | null;
  @Column({ name: 'project_id' }) projectId: string;
  @Column({ name: 'source_organisation_id', nullable: true }) sourceOrganisationId: string | null;
  @Column({ name: 'source_builder_id', nullable: true }) sourceBuilderId: string | null;
  @Column({ name: 'target_organisation_id', nullable: true }) targetOrganisationId: string | null;
  @Column({ name: 'target_builder_id', nullable: true }) targetBuilderId: string | null;
  @Column({ name: 'requested_by_user_id' }) requestedByUserId: string;
  @Column({ name: 'accepted_by_user_id', nullable: true }) acceptedByUserId: string | null;
  @Column({ default: 'Pending' }) status: string;
  @Column({ type: 'text', nullable: true }) reason: string | null;
  @Column({ name: 'idempotency_key', unique: true }) idempotencyKey: string;
  @Column({ name: 'requested_at', default: () => 'CURRENT_TIMESTAMP' }) requestedAt: Date;
  @Column({ name: 'accepted_at', nullable: true }) acceptedAt: Date | null;
  @Column({ name: 'rejected_at', nullable: true }) rejectedAt: Date | null;
  @Column({ name: 'completed_at', nullable: true }) completedAt: Date | null;
}
