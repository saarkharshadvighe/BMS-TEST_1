import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { CommunicationModule } from '../communication/communication.module';
import { DevicesModule } from '../devices/devices.module';
import { User } from '../users/entities/user.entity';
import { RealtimeService } from './realtime.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    AuthModule,
    CommunicationModule,
    DevicesModule,
  ],
  providers: [RealtimeService],
  exports: [RealtimeService],
})
export class RealtimeModule {}
