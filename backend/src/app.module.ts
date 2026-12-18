import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Distributor } from './distributors/entities/distributor.entity';
import { Organisation } from './organisations/entities/organisation.entity';
import { Society } from './societies/entities/society.entity';
import { Tower } from './towers/entities/tower.entity';
import { Device } from './devices/entities/device.entity';
import { User } from './users/entities/user.entity';
import { Role } from './users/entities/role.entity';
import { UserRoleAssignment } from './users/entities/user-role-assignment.entity';
import { StaffModule } from './staff/staff.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { NoticesModule } from './notices/notices.module';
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
import { RealtimeModule } from './realtime/realtime.module';
import { SocietyOpsModule } from './society-ops/society-ops.module';
import { DistributorApplicationsModule } from './distributor-applications/distributor-applications.module';
import { BuildersModule } from './builders/builders.module';
import { ProjectsModule } from './projects/projects.module';
import { ComplaintsModule } from './complaints/complaints.module';
import { ResidentialModule } from './residential/residential.module';
import { SeedService } from './database/seed.service';
import { buildTypeOrmOptions } from './database/database-config';
import { APP_ENTITIES } from './database/entities';

@Module({
  imports: [
    TypeOrmModule.forRoot(buildTypeOrmOptions(APP_ENTITIES)),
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
    RealtimeModule,
    SocietyOpsModule,
    DistributorApplicationsModule,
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
