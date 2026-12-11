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

@Module({
  imports: [TypeOrmModule.forFeature([Society, Organisation, Tower, Device, Invitation])],
  controllers: [SocietiesController],
  providers: [SocietiesService, MailService],
  exports: [SocietiesService],
})
export class SocietiesModule {}
