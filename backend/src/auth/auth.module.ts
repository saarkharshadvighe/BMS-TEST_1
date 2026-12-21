import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy, JWT_SECRET } from './jwt.strategy';
import { FirebaseService } from './firebase.service';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetCode } from './entities/password-reset-code.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { MailService } from '../mail/mail.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, ResidentMembership, StaffAssignment, PasswordResetCode, UserRoleAssignment]),
    PassportModule,
    JwtModule.register({
      secret: JWT_SECRET,
      signOptions: { expiresIn: '24h' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, FirebaseService, PasswordResetService, MailService],
  exports: [AuthService, JwtModule, FirebaseService],
})
export class AuthModule {}
