import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Distributor } from './distributors/entities/distributor.entity';
import { Organisation } from './organisations/entities/organisation.entity';
import { Society } from './societies/entities/society.entity';
import { Tower } from './towers/entities/tower.entity';
import { Flat } from './flats/entities/flat.entity';
import { Device } from './devices/entities/device.entity';
import { MasterController } from './devices/entities/master-controller.entity';
import { SlaveController } from './devices/entities/slave-controller.entity';
import { DeviceReading } from './devices/entities/device-reading.entity';
import { User } from './users/entities/user.entity';
import { Role } from './users/entities/role.entity';
import { Permission } from './users/entities/permission.entity';
import { UserRoleAssignment } from './users/entities/user-role-assignment.entity';
import { AuditLog } from './audit-logs/entities/audit-log.entity';
import { DistributorApplication } from './distributor-applications/entities/distributor-application.entity';
import { Invitation } from './distributor-applications/entities/invitation.entity';
import { Builder } from './builders/entities/builder.entity';
import { Project } from './projects/entities/project.entity';
import { Complaint } from './complaints/entities/complaint.entity';
import { ResidentMembership } from './residential/entities/resident-membership.entity';
import { StaffAssignment } from './staff/entities/staff-assignment.entity';
import { ProjectHandoverRequest } from './projects/entities/project-handover-request.entity';
import { ProjectHandoverHistory } from './projects/entities/project-handover-history.entity';
import { StaffModule } from './staff/staff.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { MaintenanceTask } from './maintenance/entities/maintenance-task.entity';
import { MaintenanceTaskAssignment } from './maintenance/entities/maintenance-task-assignment.entity';
import { MaintenanceTaskProgress } from './maintenance/entities/maintenance-task-progress.entity';
import { MaintenanceTaskCompletion } from './maintenance/entities/maintenance-task-completion.entity';
import { SocietyHeadAppointment } from './societies/entities/society-head-appointment.entity';
import { SocietyNotice } from './notices/entities/society-notice.entity';
import { NoticesModule } from './notices/notices.module';
import { EquipmentLifecycleHistory } from './equipment-history/entities/equipment-lifecycle-history.entity';
import { EquipmentHistoryModule } from './equipment-history/equipment-history.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { DistributorsModule } from './distributors/distributors.module';
import { OrganisationsModule } from './organisations/organisations.module';
import { SocietiesModule } from './societies/societies.module';
import { TowersModule } from './towers/towers.module';
import { FlatsModule } from './flats/flats.module';
import { DevicesModule } from './devices/devices.module';
import { HierarchyModule } from './hierarchy/hierarchy.module';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { CommunicationModule } from './communication/communication.module';
import { DistributorApplicationsModule } from './distributor-applications/distributor-applications.module';
import { BusinessOnboardingModule } from './business-onboarding/business-onboarding.module';
import { JoinRequest } from './business-onboarding/entities/join-request.entity';
import { EmailVerificationCode } from './business-onboarding/entities/email-verification-code.entity';
import { BuildersModule } from './builders/builders.module';
import { ProjectsModule } from './projects/projects.module';
import { ComplaintsModule } from './complaints/complaints.module';
import { ResidentialModule } from './residential/residential.module';
import { SeedService } from './database/seed.service';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: process.env.SQLITE_DB_PATH || 'saark_bms.sqlite',
      entities: [
        JoinRequest,
        EmailVerificationCode,
        Distributor,
        Organisation,
        Society,
        Tower,
        Flat,
        Device,
        MasterController,
        SlaveController,
        DeviceReading,
        User,
        Role,
        Permission,
        UserRoleAssignment,
        AuditLog,
        DistributorApplication,
        Invitation,
        Builder,
        Project,
        Complaint,
        ResidentMembership,
        StaffAssignment,
        ProjectHandoverRequest,
        ProjectHandoverHistory,
        MaintenanceTask,
        MaintenanceTaskAssignment,
        MaintenanceTaskProgress,
        MaintenanceTaskCompletion,
        SocietyHeadAppointment,
        SocietyNotice,
        EquipmentLifecycleHistory,
      ],
      synchronize: false,
    }),
    TypeOrmModule.forFeature([
      Distributor,
      Organisation,
      Society,
      Tower,
      Device,
      User,
      Role,
      UserRoleAssignment,
    ]),
    AuditLogsModule,
    AuthModule,
    UsersModule,
    DistributorsModule,
    OrganisationsModule,
    SocietiesModule,
    TowersModule,
    FlatsModule,
    DevicesModule,
    HierarchyModule,
    CommunicationModule,
    DistributorApplicationsModule,
    BusinessOnboardingModule,
    BuildersModule,
    ProjectsModule,
    ComplaintsModule,
    ResidentialModule,
    StaffModule,
    MaintenanceModule,
    NoticesModule,
    EquipmentHistoryModule,
  ],
  providers: [SeedService],
})
export class AppModule {}
