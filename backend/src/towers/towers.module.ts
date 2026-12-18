import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tower } from './entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { Flat } from '../flats/entities/flat.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { TowersService } from './towers.service';
import { TowersController } from './towers.controller';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Tower,
      Society,
      Device,
      Flat,
      UserRoleAssignment,
      AuditLog,
      ResidentMembership,
    ]),
  ],
  controllers: [TowersController],
  providers: [TowersService],
  exports: [TowersService],
})
export class TowersModule {}
