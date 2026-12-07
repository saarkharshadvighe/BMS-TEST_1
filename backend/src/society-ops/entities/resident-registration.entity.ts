import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('resident_registrations')
export class ResidentRegistration {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  societyId: string;

  @Column({ nullable: true })
  requestedTowerId: string;

  @Column({ nullable: true })
  requestedTowerName: string;

  @Column({ nullable: true })
  flatNumber: string;

  @Column()
  fullName: string;

  @Column()
  email: string;

  @Column({ nullable: true })
  contactNumber: string;

  @Column()
  username: string;

  // 'pending' | 'verified' | 'rejected'
  @Column({ default: 'pending' })
  status: string;

  @Column({ nullable: true })
  assignedTowerId: string;

  @Column({ nullable: true })
  assignedTowerName: string;

  @Column({ nullable: true })
  verifiedBy: string;

  @Column({ nullable: true })
  verifiedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
