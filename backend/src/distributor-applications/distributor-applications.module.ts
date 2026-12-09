import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DistributorApplication } from './entities/distributor-application.entity';
import { Invitation } from './entities/invitation.entity';
import { DistributorApplicationsService } from './distributor-applications.service';
import { DistributorApplicationsController } from './distributor-applications.controller';
import { MailService } from '../mail/mail.service';

@Module({
  imports: [TypeOrmModule.forFeature([DistributorApplication, Invitation])],
  controllers: [DistributorApplicationsController],
  providers: [DistributorApplicationsService, MailService],
  exports: [DistributorApplicationsService],
})
export class DistributorApplicationsModule {}
