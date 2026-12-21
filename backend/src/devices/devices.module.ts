import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Device } from './entities/device.entity';
import { MasterController } from './entities/master-controller.entity';
import { SlaveController } from './entities/slave-controller.entity';
import { DeviceReading } from './entities/device-reading.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Builder } from '../builders/entities/builder.entity';
import { DevicesService } from './devices.service';
import { DevicesController, ResidentTanksController } from './devices.controller';
import { CommunicationModule } from '../communication/communication.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Device,
      MasterController,
      SlaveController,
      DeviceReading,
      Tower,
      Society,
      Organisation,
      Distributor,
      Builder,
    ]),
    CommunicationModule,
  ],
  controllers: [DevicesController, ResidentTanksController],
  providers: [DevicesService],
  exports: [DevicesService],
})
export class DevicesModule {}
