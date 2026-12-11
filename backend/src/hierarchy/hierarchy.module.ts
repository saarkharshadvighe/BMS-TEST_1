import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { HierarchyService } from './hierarchy.service';
import { HierarchyController } from './hierarchy.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Distributor,
      Organisation,
      Society,
      Tower,
      Device,
      User,
      UserRoleAssignment,
    ]),
  ],
  controllers: [HierarchyController],
  providers: [HierarchyService],
})
export class HierarchyModule {}
