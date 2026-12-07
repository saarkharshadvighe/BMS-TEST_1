import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('society_problems')
export class SocietyProblem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  societyId: string;

  @Column({ nullable: true })
  towerId: string;

  @Column({ nullable: true })
  towerName: string;

  @Column({ nullable: true })
  flatNumber: string;

  @Column()
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ default: 'other' })
  category: string;

  // 'pending' | 'verified' | 'assigned' | 'solved' | 'rejected' | 'escalated_to_org'
  @Column({ default: 'pending' })
  status: string;

  @Column({ nullable: true })
  reportedByUserId: string;

  @Column({ nullable: true })
  reportedByName: string;

  @Column({ nullable: true })
  assignedStaffId: string;

  @Column({ nullable: true })
  assignedStaffName: string;

  @Column({ type: 'text', nullable: true })
  resolutionNote: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
