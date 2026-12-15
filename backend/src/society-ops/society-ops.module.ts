import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StaffMember } from './entities/staff-member.entity';
import { SocietyProblem } from './entities/society-problem.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ResidentRegistration } from './entities/resident-registration.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { CommunicationModule } from '../communication/communication.module';
import { AuthModule } from '../auth/auth.module';
import { SocietyOpsService } from './society-ops.service';
import {
  PublicSocietyOpsController,
  SocietyOpsController,
} from './society-ops.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StaffMember,
      SocietyProblem,
      ChatMessage,
      ResidentRegistration,
      Society,
      Tower,
      Flat,
      Device,
      User,
      UserRoleAssignment,
    ]),
    CommunicationModule,
    AuthModule,
  ],
  controllers: [SocietyOpsController, PublicSocietyOpsController],
  providers: [SocietyOpsService],
  exports: [SocietyOpsService],
})
export class SocietyOpsModule {}
