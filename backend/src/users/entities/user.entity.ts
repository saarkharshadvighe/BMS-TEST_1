import { Entity, Column, OneToMany } from 'typeorm';
import { BaseAuditEntity } from '../../common/entities/base.entity';
import { UserRoleAssignment } from './user-role-assignment.entity';

@Entity('users')
export class User extends BaseAuditEntity {
  @Column({ name: 'full_name' })
  fullName: string;

  @Column({ unique: true })
  email: string;

  @Column({ name: 'contact_number', nullable: true })
  contactNumber: string;

  @Column({ unique: true })
  username: string;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Column({
    name: 'firebase_uid',
    type: 'varchar',
    length: 128,
    unique: true,
    nullable: true,
  })
  firebaseUid: string | null;

  @OneToMany(() => UserRoleAssignment, (assignment) => assignment.user)
  assignments: UserRoleAssignment[];
}
