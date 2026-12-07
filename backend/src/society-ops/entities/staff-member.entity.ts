import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('staff_members')
export class StaffMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  societyId: string;

  @Column({ nullable: true })
  userId: string;

  @Column()
  fullName: string;

  // e.g. 'plumber', 'watchman', 'electrician', 'cleaner', 'supervisor', 'other'
  @Column({ default: 'other' })
  staffRole: string;

  @Column({ nullable: true })
  contactNumber: string;

  @Column({ nullable: true })
  email: string;

  @Column({ nullable: true })
  username: string;

  // 'society' (whole society) | 'towers' (specific 1 or many towers)
  @Column({ default: 'society' })
  assignmentScope: string;

  @Column({ type: 'simple-json', default: '[]' })
  towerIds: string[];

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
