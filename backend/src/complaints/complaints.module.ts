import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Complaint } from './entities/complaint.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { ComplaintsService } from './complaints.service';
import { ComplaintsController } from './complaints.controller';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Complaint, Society, Tower, Flat, ResidentMembership, UserRoleAssignment, StaffAssignment])],
  controllers: [ComplaintsController],
  providers: [ComplaintsService],
  exports: [ComplaintsService],
})
export class ComplaintsModule {}
