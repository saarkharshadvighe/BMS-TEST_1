import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tower } from './entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { TowersService } from './towers.service';
import { TowersController } from './towers.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Tower, Society, Device])],
  controllers: [TowersController],
  providers: [TowersService],
  exports: [TowersService],
})
export class TowersModule {}
