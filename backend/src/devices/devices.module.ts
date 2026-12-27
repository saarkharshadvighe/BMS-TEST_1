import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Device } from './entities/device.entity';
import { MasterController } from './entities/master-controller.entity';
import { SlaveController } from './entities/slave-controller.entity';
import { DeviceReading } from './entities/device-reading.entity';
import { TankHistory } from './entities/tank-history.entity';
import { AdminRegisterHistory } from './entities/admin-register-history.entity';
import { SensorAnomalyEvent } from './entities/sensor-anomaly-event.entity';
import { SensorLearningProfile } from './entities/sensor-learning-profile.entity';
import { TankHistoryService } from './tank-history.service';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { DevicesService } from './devices.service';
import { DevicesController } from './devices.controller';
import { AdminHistoryController } from './admin-history.controller';
import { CommunicationModule } from '../communication/communication.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Device,
      MasterController,
      SlaveController,
      DeviceReading,
      TankHistory,
      AdminRegisterHistory,
      SensorAnomalyEvent,
      SensorLearningProfile,
      Tower,
      Society,
      Organisation,
      Distributor,
    ]),
    CommunicationModule,
    AuditLogsModule,
  ],
  controllers: [DevicesController, AdminHistoryController],
  providers: [DevicesService, TankHistoryService],
  exports: [DevicesService, TankHistoryService],
})
export class DevicesModule {}
