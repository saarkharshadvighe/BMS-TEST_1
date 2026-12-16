import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { User } from './user.entity';

@Entity('user_role_assignments')
export class UserRoleAssignment extends BaseAuditEntity {
  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, (user) => user.assignments)
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column()
  role: string;

  @Column({ name: 'distributor_id', nullable: true })
  distributorId: string | null;

  @Column({ name: 'organisation_id', nullable: true })
  organisationId: string | null;

  @Column({ name: 'builder_id', nullable: true })
  builderId: string | null;

  @Column({ name: 'society_id', nullable: true })
  societyId: string | null;

  @Column({ name: 'tower_id', nullable: true })
  towerId: string | null;

  @Column({ name: 'flat_id', nullable: true })
  flatId: string | null;

  @Column({ name: 'floor_number', type: 'integer', nullable: true })
  floorNumber: number | null;

  @Column({ name: 'flat_number', nullable: true })
  flatNumber: string | null;

  @Column({ name: 'resident_type', nullable: true })
  residentType: string | null;
}
