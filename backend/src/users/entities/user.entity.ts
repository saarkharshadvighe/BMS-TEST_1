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

  @Column({ name: 'email_verified', default: true })
  emailVerified: boolean;

  /** Set for accounts created with a temporary password; cleared by POST /auth/change-password. */
  @Column({ name: 'must_change_password', default: false })
  mustChangePassword: boolean;

  @OneToMany(() => UserRoleAssignment, (assignment) => assignment.user)
  assignments: UserRoleAssignment[];
}
