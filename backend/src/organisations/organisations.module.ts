import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organisation } from './entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Device } from '../devices/entities/device.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Project } from '../projects/entities/project.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { OrganisationsService } from './organisations.service';
import { OrganisationsController } from './organisations.controller';
import { OrganisationPublicController } from './organisation-public.controller';
import { OrganisationOnboardingService } from './organisation-onboarding.service';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { MailService } from '../mail/mail.service';
import { BusinessLifecycleModule } from '../business-lifecycle/business-lifecycle.module';

@Module({
  imports: [TypeOrmModule.forFeature([
    Organisation,
    Distributor,
    Builder,
    Project,
    Society,
    Tower,
    Flat,
    Device,
    User,
    UserRoleAssignment,
    Invitation,
  ]), BusinessLifecycleModule],
  controllers: [OrganisationsController, OrganisationPublicController],
  providers: [OrganisationsService, OrganisationOnboardingService, MailService],
  exports: [OrganisationsService],
})
export class OrganisationsModule {}
