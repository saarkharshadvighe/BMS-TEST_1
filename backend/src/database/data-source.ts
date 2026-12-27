import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { buildSqliteTypeOrmOptions } from './sqlite-config';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { MasterController } from '../devices/entities/master-controller.entity';
import { SlaveController } from '../devices/entities/slave-controller.entity';
import { DeviceReading } from '../devices/entities/device-reading.entity';
import { TankHistory } from '../devices/entities/tank-history.entity';
import { AdminRegisterHistory } from '../devices/entities/admin-register-history.entity';
import { SensorAnomalyEvent } from '../devices/entities/sensor-anomaly-event.entity';
import { SensorLearningProfile } from '../devices/entities/sensor-learning-profile.entity';
import { User } from '../users/entities/user.entity';
import { PasswordResetToken } from '../auth/entities/password-reset-token.entity';
import { Role } from '../users/entities/role.entity';
import { Permission } from '../users/entities/permission.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { BrokerSettings } from '../communication/entities/broker-settings.entity';
import { WriteCommand } from '../communication/entities/write-command.entity';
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

export const APP_ENTITIES = [
  Distributor,
  Organisation,
  Society,
  Tower,
  Flat,
  Device,
  MasterController,
  SlaveController,
  DeviceReading,
  TankHistory,
  AdminRegisterHistory,
  SensorAnomalyEvent,
  SensorLearningProfile,
  User,
  PasswordResetToken,
  Role,
  Permission,
  UserRoleAssignment,
  AuditLog,
  BrokerSettings,
  WriteCommand,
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
];

const opts = buildSqliteTypeOrmOptions(APP_ENTITIES) as DataSourceOptions;
export default new DataSource(opts);
