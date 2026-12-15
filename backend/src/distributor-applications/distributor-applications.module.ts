import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DistributorApplication } from './entities/distributor-application.entity';
import { Invitation } from './entities/invitation.entity';
import { DistributorApplicationsService } from './distributor-applications.service';
import { DistributorApplicationsController } from './distributor-applications.controller';
import { MailService } from '../mail/mail.service';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([DistributorApplication, Invitation]),
    AuthModule,
  ],
  controllers: [DistributorApplicationsController],
  providers: [DistributorApplicationsService, MailService, OptionalJwtAuthGuard],
  exports: [DistributorApplicationsService],
})
export class DistributorApplicationsModule {}
