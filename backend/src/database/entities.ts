import { Distributor } from '../distributors/entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { MasterController } from '../devices/entities/master-controller.entity';
import { SlaveController } from '../devices/entities/slave-controller.entity';
import { DeviceReading } from '../devices/entities/device-reading.entity';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/entities/role.entity';
import { Permission } from '../users/entities/permission.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { BrokerSettings } from '../communication/entities/broker-settings.entity';
import { WriteCommand } from '../communication/entities/write-command.entity';
import { PasswordResetCode } from '../auth/entities/password-reset-code.entity';
import { DistributorApplication } from '../distributor-applications/entities/distributor-application.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Project } from '../projects/entities/project.entity';
import { Complaint } from '../complaints/entities/complaint.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { StaffMember } from '../society-ops/entities/staff-member.entity';
import { SocietyProblem } from '../society-ops/entities/society-problem.entity';
import { ChatMessage } from '../society-ops/entities/chat-message.entity';
import { ResidentRegistration } from '../society-ops/entities/resident-registration.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { ProjectHandoverRequest } from '../projects/entities/project-handover-request.entity';
import { ProjectHandoverHistory } from '../projects/entities/project-handover-history.entity';
import { MaintenanceTask } from '../maintenance/entities/maintenance-task.entity';
import { MaintenanceTaskAssignment } from '../maintenance/entities/maintenance-task-assignment.entity';
import { MaintenanceTaskProgress } from '../maintenance/entities/maintenance-task-progress.entity';
import { MaintenanceTaskCompletion } from '../maintenance/entities/maintenance-task-completion.entity';
import { SocietyHeadAppointment } from '../societies/entities/society-head-appointment.entity';
import { SocietyNotice } from '../notices/entities/society-notice.entity';
import { EquipmentLifecycleHistory } from '../equipment-history/entities/equipment-lifecycle-history.entity';

/** Every persisted entity. The single list used by the app, the TypeORM CLI and DB scripts. */
export const APP_ENTITIES: Function[] = [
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
  BrokerSettings,
  WriteCommand,
  PasswordResetCode,
  DistributorApplication,
  Invitation,
  Builder,
  Project,
  Complaint,
  ResidentMembership,
  StaffMember,
  SocietyProblem,
  ChatMessage,
  ResidentRegistration,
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
];
