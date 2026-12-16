import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MaintenanceTask } from './entities/maintenance-task.entity';
import { MaintenanceTaskAssignment } from './entities/maintenance-task-assignment.entity';
import { MaintenanceTaskProgress } from './entities/maintenance-task-progress.entity';
import { MaintenanceTaskCompletion } from './entities/maintenance-task-completion.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { Society } from '../societies/entities/society.entity';
import { MaintenanceService } from './maintenance.service';
import { MaintenanceController } from './maintenance.controller';
@Module({ imports: [TypeOrmModule.forFeature([MaintenanceTask, MaintenanceTaskAssignment, MaintenanceTaskProgress, MaintenanceTaskCompletion, StaffAssignment, Society])], providers: [MaintenanceService], controllers: [MaintenanceController] })
export class MaintenanceModule {}
