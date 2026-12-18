import { MailService } from '../mail/mail.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ResidentMembership } from './entities/resident-membership.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { ResidentialService } from './residential.service';
import { ResidentialController } from './residential.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ResidentMembership, Society, Tower, Flat, User]),
    AuthModule,
  ],
  controllers: [ResidentialController],
  providers: [ResidentialService, MailService],
  exports: [ResidentialService],
})
export class ResidentialModule {}
