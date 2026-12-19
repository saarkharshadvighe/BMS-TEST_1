import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { MailService } from '../mail/mail.service';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { JoinRequest } from './entities/join-request.entity';
import { EmailVerificationCode } from './entities/email-verification-code.entity';
import { BusinessOnboardingController } from './business-onboarding.controller';
import { BusinessOnboardingService } from './business-onboarding.service';
import { JoinRequestsController } from './join-requests.controller';
import { JoinRequestsService } from './join-requests.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Organisation, Builder, Invitation, JoinRequest, EmailVerificationCode]),
    AuditLogsModule,
  ],
  controllers: [BusinessOnboardingController, JoinRequestsController],
  providers: [BusinessOnboardingService, JoinRequestsService, MailService],
})
export class BusinessOnboardingModule {}
