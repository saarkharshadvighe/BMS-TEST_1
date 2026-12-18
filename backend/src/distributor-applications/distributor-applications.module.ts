import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DistributorApplication } from './entities/distributor-application.entity';
import { Invitation } from './entities/invitation.entity';
import { DistributorApplicationsService } from './distributor-applications.service';
import { DistributorApplicationsController } from './distributor-applications.controller';
import { MailService } from '../mail/mail.service';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { AuthModule } from '../auth/auth.module';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Society } from '../societies/entities/society.entity';
import { SocietyHeadAppointment } from '../societies/entities/society-head-appointment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DistributorApplication,
      Invitation,
      Organisation,
      Builder,
      Society,
      SocietyHeadAppointment,
    ]),
    AuthModule,
  ],
  controllers: [DistributorApplicationsController],
  providers: [DistributorApplicationsService, MailService, OptionalJwtAuthGuard],
  exports: [DistributorApplicationsService],
})
export class DistributorApplicationsModule {}
