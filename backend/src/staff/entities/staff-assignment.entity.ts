import { Entity, Column } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';

@Entity('staff_assignments')
export class StaffAssignment extends BaseAuditEntity {
  @Column({ name: 'user_id' }) userId: string;
  @Column({ name: 'society_id' }) societyId: string;
  @Column() role: string;
  @Column({ type: 'text', nullable: true }) responsibilities: string | null;
}
