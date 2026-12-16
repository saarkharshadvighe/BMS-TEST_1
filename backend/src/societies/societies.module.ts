import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Society } from './entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { SocietiesService } from './societies.service';
import { SocietiesController } from './societies.controller';
import { MailService } from '../mail/mail.service';
import { Builder } from '../builders/entities/builder.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { SocietyHeadAppointment } from './entities/society-head-appointment.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Society, Organisation, Builder, Tower, Device, Invitation, UserRoleAssignment, ResidentMembership, Flat, User, SocietyHeadAppointment])],
  controllers: [SocietiesController],
  providers: [SocietiesService, MailService],
  exports: [SocietiesService],
})
export class SocietiesModule {}
