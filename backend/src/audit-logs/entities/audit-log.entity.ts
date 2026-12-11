import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @Column({ name: 'user_name', nullable: true })
  userName: string;

  @Column({ name: 'action_type' })
  actionType: string;

  @Column({ name: 'entity_type' })
  entityType: string;

  @Column({ name: 'entity_id', nullable: true })
  entityId: string;

  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string;

  @Column({ name: 'society_id', nullable: true })
  societyId: string;

  @Column({ name: 'previous_values', type: 'text', nullable: true })
  previousValues: string;

  @Column({ name: 'updated_values', type: 'text', nullable: true })
  updatedValues: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
