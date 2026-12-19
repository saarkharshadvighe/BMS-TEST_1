import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { jwtSecret } from '../common/config/required-env';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, ResidentMembership, StaffAssignment]),
    PassportModule,
    // Read when the module is created, so a missing JWT_SECRET fails clearly.
    JwtModule.registerAsync({
      useFactory: () => ({ secret: jwtSecret(), signOptions: { expiresIn: '24h' } }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}
