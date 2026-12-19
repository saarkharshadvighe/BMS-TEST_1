import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Builder } from './entities/builder.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { BuildersService } from './builders.service';
import { BuildersController } from './builders.controller';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { MailService } from '../mail/mail.service';
import { BusinessLifecycleModule } from '../business-lifecycle/business-lifecycle.module';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { Project } from '../projects/entities/project.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Builder, Organisation, Invitation, Society, Tower, Flat, Device, Project, ResidentMembership]), BusinessLifecycleModule],
  controllers: [BuildersController],
  providers: [BuildersService, MailService],
  exports: [BuildersService],
})
export class BuildersModule {}
