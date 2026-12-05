import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Society } from './entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { SocietiesService } from './societies.service';
import { SocietiesController } from './societies.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Society, Organisation, Tower, Device])],
  controllers: [SocietiesController],
  providers: [SocietiesService],
  exports: [SocietiesService],
})
export class SocietiesModule {}
