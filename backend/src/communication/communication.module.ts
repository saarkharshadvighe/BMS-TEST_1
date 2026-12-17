import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommunicationService } from './communication.service';
import { CommunicationController } from './communication.controller';
import { WriteCommandService } from './write-command.service';
import { BrokerSettings } from './entities/broker-settings.entity';
import { WriteCommand } from './entities/write-command.entity';
import { Device } from '../devices/entities/device.entity';

@Module({
  imports: [TypeOrmModule.forFeature([BrokerSettings, WriteCommand, Device])],
  controllers: [CommunicationController],
  providers: [CommunicationService, WriteCommandService],
  exports: [CommunicationService, WriteCommandService],
})
export class CommunicationModule {}
