import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Flat } from './entities/flat.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { FlatsService } from './flats.service';
import { FlatsController } from './flats.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Flat, Tower, Society, Device, UserRoleAssignment]),
  ],
  controllers: [FlatsController],
  providers: [FlatsService],
  exports: [FlatsService],
})
export class FlatsModule {}
