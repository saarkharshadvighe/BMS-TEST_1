import 'reflect-metadata';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { Distributor } from '../src/distributors/entities/distributor.entity';
import { Organisation } from '../src/organisations/entities/organisation.entity';
import { Builder } from '../src/builders/entities/builder.entity';
import { Society } from '../src/societies/entities/society.entity';
import { Tower } from '../src/towers/entities/tower.entity';
import { Flat } from '../src/flats/entities/flat.entity';
import { Device } from '../src/devices/entities/device.entity';
import { User } from '../src/users/entities/user.entity';
import { UserRoleAssignment } from '../src/users/entities/user-role-assignment.entity';
import { ResidentMembership } from '../src/residential/entities/resident-membership.entity';
import { Role } from '../src/users/entities/role.entity';
import { Permission } from '../src/users/entities/permission.entity';
import { AuditLog } from '../src/audit-logs/entities/audit-log.entity';
import { DistributorApplication } from '../src/distributor-applications/entities/distributor-application.entity';
import { Invitation } from '../src/distributor-applications/entities/invitation.entity';
import { MasterController } from '../src/devices/entities/master-controller.entity';
import { SlaveController } from '../src/devices/entities/slave-controller.entity';
import { DeviceReading } from '../src/devices/entities/device-reading.entity';
import { Project } from '../src/projects/entities/project.entity';
import { Complaint } from '../src/complaints/entities/complaint.entity';
import { StaffAssignment } from '../src/staff/entities/staff-assignment.entity';
import { MaintenanceTask } from '../src/maintenance/entities/maintenance-task.entity';
import { MaintenanceTaskAssignment } from '../src/maintenance/entities/maintenance-task-assignment.entity';
import { MaintenanceTaskProgress } from '../src/maintenance/entities/maintenance-task-progress.entity';
import { MaintenanceTaskCompletion } from '../src/maintenance/entities/maintenance-task-completion.entity';
import { SocietyNotice } from '../src/notices/entities/society-notice.entity';
import { EquipmentLifecycleHistory } from '../src/equipment-history/entities/equipment-lifecycle-history.entity';
import { ProjectHandoverRequest } from '../src/projects/entities/project-handover-request.entity';
import { ProjectHandoverHistory } from '../src/projects/entities/project-handover-history.entity';
import { assertSqliteOnlyScript } from '../src/database/database-config';

assertSqliteOnlyScript('npm run seed:demo');

const MARKER = 'demo-seed-task0-v1';
const DB_PATH = process.env.SQLITE_DB_PATH || path.resolve(__dirname, '..', 'saark_bms.sqlite');
const CREDENTIALS_PATH = path.resolve(__dirname, '..', '.demo-credentials-task0.md');

const entities = [
  Distributor, Organisation, Society, Tower, Flat, Device, MasterController,
  SlaveController, DeviceReading, User, Role, Permission, UserRoleAssignment,
  AuditLog, DistributorApplication, Invitation, Builder, Project, Complaint,
  ResidentMembership,
  StaffAssignment,
  MaintenanceTask, MaintenanceTaskAssignment, MaintenanceTaskProgress, MaintenanceTaskCompletion, SocietyNotice, EquipmentLifecycleHistory,
  ProjectHandoverRequest, ProjectHandoverHistory,
];

const source = new DataSource({ type: 'sqlite', database: DB_PATH, entities, synchronize: false });

type Credential = { email: string; username: string; password?: string; role: string; scope: string; dashboard: string };
const credentials: Credential[] = [];

function generatedName(prefix: string, index: number) { return `${prefix} ${String(index).padStart(2, '0')}`; }
function passwordFor(email: string) { return `D${crypto.createHash('sha256').update(`${MARKER}:${email}`).digest('hex').slice(0, 16)}!`; }
function stamp<T extends Record<string, any>>(values: T) { return { ...values, createdBy: MARKER, updatedBy: MARKER }; }

async function findOrCreate<T extends ObjectLiteral>(manager: EntityManager, entity: any, where: any, values: any): Promise<T> {
  const repo = manager.getRepository<T>(entity);
  const existing = await repo.findOne({ where });
  if (existing) return existing;
  return (await repo.save(repo.create(stamp(values) as any))) as unknown as T;
}

async function account(manager: EntityManager, fullName: string, email: string, role: string, scope: any, dashboard: string) {
  const repo = manager.getRepository(User);
  let user = await repo.findOne({ where: { email } });
  const password = passwordFor(email);
  if (!user) {
    user = await repo.save(repo.create(stamp({
      fullName, email, username: email.split('@')[0], contactNumber: '+91-90000' + String(credentials.length).padStart(5, '0'),
      passwordHash: await bcrypt.hash(password, 10), isEnabled: true,
    })));
  }
  const assignments = manager.getRepository(UserRoleAssignment);
  let createdAssignment = false;
  let existingAssignment = await assignments.findOne({ where: { userId: user.id, role, ...scope } });
  if (!existingAssignment) {
    const generatedAssignment = await assignments.findOne({ where: { userId: user.id, role, createdBy: MARKER } });
    if (generatedAssignment) {
      Object.assign(generatedAssignment, scope, { updatedBy: MARKER });
      existingAssignment = await assignments.save(generatedAssignment);
    } else {
      const created = assignments.create(stamp({ userId: user.id, role, ...scope }) as any) as unknown as UserRoleAssignment;
      existingAssignment = await assignments.save(created);
      createdAssignment = true;
    }
  }
  credentials.push({ email, username: user.username, password: createdAssignment ? password : undefined, role, scope: JSON.stringify(scope), dashboard });
  return user;
}

async function cleanup(manager: EntityManager) {
  // Delete only rows created by this script, from leaves to roots. Foreign keys
  // are enabled and any later non-demo child causes the transaction to abort.
  const tables = [MaintenanceTaskProgress, MaintenanceTaskCompletion, MaintenanceTaskAssignment, MaintenanceTask, SocietyNotice, EquipmentLifecycleHistory, ProjectHandoverHistory, ProjectHandoverRequest, ResidentMembership, StaffAssignment, UserRoleAssignment, Device, Flat, Tower, Society, Builder, Organisation, User, Distributor];
  for (const entity of tables) {
    const repo = manager.getRepository(entity);
    const rows = await repo.find({ where: { createdBy: MARKER } as any });
    if (rows.length) await repo.remove(rows);
  }
}

async function seed(manager: EntityManager) {
  const demoNetworks = [
    ['Bajaj Industries', 'Bajaj Industries BMS', '#0F766E'],
    ['Meridian Water Systems', 'Meridian Water BMS', '#1D4ED8'],
    ['Aranya Infrastructure', 'Aranya Infrastructure BMS', '#7C3AED'],
  ];
  const distributors: Distributor[] = [];
  for (let i = 0; i < demoNetworks.length; i++) {
    const [name, bmsDisplayName, primaryColor] = demoNetworks[i];
    distributors.push(await findOrCreate<Distributor>(manager, Distributor, { name }, {
      name, bmsDisplayName, ownerName: `${name} Administration`, address: `${name} Business Park`,
      city: ['Mumbai', 'Bengaluru', 'Hyderabad'][i], state: ['Maharashtra', 'Karnataka', 'Telangana'][i],
      pincode: ['400001', '560001', '500001'][i], isEnabled: true, organisationsLimit: 25,
      primaryColor, secondaryColor: '#0D9488', theme: 'saark-navy', contactEmail: `admin${i + 1}@demo.saark.local`,
    }));
  }

  const organisations: Organisation[] = [];
  const subOrganisations: Organisation[] = [];
  for (let i = 0; i < 8; i++) {
    const distributor = distributors[i % distributors.length];
    const organisation = await findOrCreate<Organisation>(manager, Organisation, { name: generatedName(['Bajaj', 'Meridian', 'Aranya'][i % 3] + ' ' + ['Renewables', 'Waterworks', 'Urban Living', 'Property Group'][i % 4], i + 1) }, {
      name: generatedName(['Bajaj', 'Meridian', 'Aranya'][i % 3] + ' ' + ['Renewables', 'Waterworks', 'Urban Living', 'Property Group'][i % 4], i + 1), distributorId: distributor.id,
      address: `${10 + i} Enterprise Avenue`, city: ['Mumbai', 'Bengaluru', 'Hyderabad'][i % 3], pincode: `4${String(1000 + i).slice(-4)}`,
      contact: `+91-91${String(10000000 + i).slice(-8)}`, deviceLimit: 250, isEnabled: true, isPaid: true,
    });
    organisations.push(organisation);
    await account(manager, `${organisation.name} Administrator`, `org${i + 1}@demo.saark.local`, 'organisation_admin', { distributorId: distributor.id, organisationId: organisation.id }, 'Organisation workspace');
  }
  for (let i = 0; i < 6; i++) {
    const parent = organisations[i];
    const child = await findOrCreate<Organisation>(manager, Organisation, { name: `Bajaj ${['Solar', 'Water', 'Urban', 'Facilities', 'Energy', 'Homes'][i]} Solutions` }, {
      name: `Bajaj ${['Solar', 'Water', 'Urban', 'Facilities', 'Energy', 'Homes'][i]} Solutions`, distributorId: parent.distributorId,
      parentOrganisationId: parent.id, address: `${20 + i} Network Road`, city: 'Mumbai', pincode: `400${20 + i}`, deviceLimit: 100, isEnabled: true, isPaid: true,
    });
    subOrganisations.push(child);
    await account(manager, `${child.name} Administrator`, `suborg${i + 1}@demo.saark.local`, 'organisation_admin', { distributorId: child.distributorId, organisationId: child.id }, 'Sub-organisation workspace');
  }
  for (let i = 0; i < distributors.length; i++) {
    await account(manager, `${distributors[i].name} Administrator`, `distributor${i + 1}@demo.saark.local`, 'distributor_admin', { distributorId: distributors[i].id }, 'Distributor workspace');
  }

  const builders: Builder[] = [];
  const subBuilders: Builder[] = [];
  for (let i = 0; i < 10; i++) {
    const organisation = organisations[i % organisations.length];
    const builder = await findOrCreate<Builder>(manager, Builder, { name: `Crest ${['Developers', 'Homes', 'Construction', 'Estates', 'Projects'][i % 5]} ${i + 1}` }, {
      name: `Crest ${['Developers', 'Homes', 'Construction', 'Estates', 'Projects'][i % 5]} ${i + 1}`, code: `CRST-${String(i + 1).padStart(2, '0')}`,
      distributorId: organisation.distributorId, organisationId: organisation.id, city: 'Mumbai', state: 'Maharashtra', contact: `+91-92${String(10000000 + i).slice(-8)}`,
    });
    builders.push(builder);
  }
  for (let i = 0; i < 8; i++) {
    const parent = builders[i];
    const subBuilder = await findOrCreate<Builder>(manager, Builder, { name: `Crest Partner ${i + 1}` }, {
      name: `Crest Partner ${i + 1}`, code: `CRST-SB-${String(i + 1).padStart(2, '0')}`,
      distributorId: parent.distributorId, organisationId: parent.organisationId, parentBuilderId: parent.id, city: 'Mumbai', state: 'Maharashtra', contact: `+91-93${String(10000000 + i).slice(-8)}`,
    });
    subBuilders.push(subBuilder);
  }
  for (let i = 0; i < builders.length; i++) {
    await account(manager, `Demo ${builders[i].name} Administrator`, `builder${i + 1}@demo.saark.local`, 'builder_admin', { distributorId: builders[i].distributorId, organisationId: builders[i].organisationId, builderId: builders[i].id }, 'Builder workspace');
  }
  for (let i = 0; i < subBuilders.length; i++) {
    await account(manager, `Demo ${subBuilders[i].name} Administrator`, `subbuilder${i + 1}@demo.saark.local`, 'subbuilder_admin', { distributorId: subBuilders[i].distributorId, organisationId: subBuilders[i].organisationId, builderId: subBuilders[i].id }, 'Sub-builder workspace');
  }

  const societies: Society[] = [];
  for (let i = 0; i < 15; i++) {
    const organisation = (i < 6 ? subOrganisations[i] : organisations[i % organisations.length]);
    const builder = i >= 8 ? (i % 2 === 0 ? builders[i % builders.length] : subBuilders[i % subBuilders.length]) : null;
    const societyName = `Lakeview ${['Heights', 'Residences', 'Gardens', 'Enclave', 'Terraces'][i % 5]} ${i + 1}`;
    const society = await findOrCreate<Society>(manager, Society, { name: societyName }, {
      name: societyName, societyCode: `DEMO-${String(i + 1).padStart(3, '0')}`,
      distributorId: builder?.distributorId ?? organisation.distributorId, organisationId: builder ? null : organisation.id, builderId: builder?.id ?? null, address: `${i + 1} Lake Road`, city: 'Mumbai', postalCode: `400${30 + i}`,
      email: `society${i + 1}@demo.saark.local`, headName: `Society Head ${i + 1}`, isEnabled: true,
    });
    if (society.createdBy === MARKER && (society.builderId !== (builder?.id ?? null) || society.organisationId !== (builder ? null : organisation.id))) {
      society.builderId = builder?.id ?? null;
      society.organisationId = builder ? null : organisation.id;
      society.distributorId = builder?.distributorId ?? organisation.distributorId;
      await manager.getRepository(Society).save(society);
    }
    societies.push(society);
  }

  const flats: Flat[] = [];
  const towers: Tower[] = [];
  for (let i = 0; i < 30; i++) {
    const society = societies[i % societies.length];
    const tower = await findOrCreate<Tower>(manager, Tower, { name: `Tower ${String.fromCharCode(65 + (i % 5))}-${Math.floor(i / 5) + 1}`, societyId: society.id }, {
      societyId: society.id, name: `Tower ${String.fromCharCode(65 + (i % 5))}-${Math.floor(i / 5) + 1}`, code: `DEMO-T-${String(i + 1).padStart(3, '0')}`, floors: 5, flats: 20, flatsPerFloor: 4,
      description: 'Development demo tower; no live telemetry is generated.', isEnabled: true,
    });
    towers.push(tower);
    const flatRepo = manager.getRepository(Flat);
    for (let floor = 1; floor <= 5; floor++) for (let unit = 1; unit <= 4; unit++) {
      const flat = await findOrCreate<Flat>(manager, Flat, { towerId: tower.id, flatNumber: `${floor}${String(unit).padStart(2, '0')}` }, {
        towerId: tower.id, floorNumber: floor, flatNumber: `${floor}${String(unit).padStart(2, '0')}`, flatType: 'Residential', occupancyStatus: 'Vacant', notes: 'Development demo flat',
      });
      flats.push(flat);
    }
  }

  const societyHeadRepo = manager.getRepository(User);
  for (let i = 0; i < societies.length; i++) {
    const society = societies[i];
    await account(manager, `Demo Society Head ${i + 1}`, `head${i + 1}@demo.saark.local`, 'society_admin', { distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id }, 'Society Head workspace');
  }
  const staffRepo = manager.getRepository(StaffAssignment);
  for (let i = 0; i < societies.length; i++) {
    const society = societies[i];
    const role = i % 2 === 0 ? 'technician' : 'staff';
    const user = await account(manager, `Demo ${role} ${i + 1}`, `${role}${i + 1}@demo.saark.local`, role, { distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id }, 'Staff workspace');
    await findOrCreate<StaffAssignment>(manager, StaffAssignment, { userId: user.id, societyId: society.id, role }, { userId: user.id, societyId: society.id, role, responsibilities: role === 'technician' ? 'Equipment maintenance and complaint resolution' : 'Society maintenance coordination', isEnabled: true });
  }
  for (let i = 0; i < 100; i++) {
    const flat = flats[i];
    const tower = towers.find((item) => item.id === flat.towerId)!;
    const society = societies.find((item) => item.id === tower.societyId)!;
    const email = `resident${i + 1}@demo.saark.local`;
    const user = await account(manager, `Demo Resident ${i + 1}`, email, 'viewer', { distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id, towerId: tower.id, flatId: flat.id, floorNumber: flat.floorNumber, flatNumber: flat.flatNumber }, 'Residential workspace');
    const membershipRepo = manager.getRepository(ResidentMembership);
    const existing = await membershipRepo.findOne({ where: { userId: user.id, flatId: flat.id, createdBy: MARKER } });
    if (!existing) await membershipRepo.save(membershipRepo.create(stamp({ userId: user.id, societyId: society.id, towerId: tower.id, flatId: flat.id, floorNumber: flat.floorNumber, flatNumber: flat.flatNumber, residentType: i % 3 === 0 ? 'Tenant' : 'Owner', emailVerified: true, status: 'Approved', approvedBy: 'demo-seed', approvedAt: new Date() })));
    if (flat.occupancyStatus === 'Vacant') { flat.occupancyStatus = 'Occupied'; await manager.getRepository(Flat).save(flat); }
  }

  const deviceRepo = manager.getRepository(Device);
  for (let i = 0; i < 30; i++) {
    const tower = towers[i];
    await findOrCreate<Device>(manager, Device, { name: `Demo ${['Pump', 'Tank', 'Controller'][i % 3]} ${String(i + 1).padStart(2, '0')}`, towerId: tower.id }, {
      towerId: tower.id, name: `Demo ${['Pump', 'Tank', 'Controller'][i % 3]} ${String(i + 1).padStart(2, '0')}`, deviceType: ['Pump', 'Tank Level Sensor', 'Controller'][i % 3],
      slaveAddress: `DEMO-SLV-${String(i + 1).padStart(3, '0')}`, fetchingInterval: 60, fetchingIntervalUnit: 'seconds', dataAddress: '40001', registerCount: 2,
      description: 'Development registration only; no live telemetry or hardware control.', configStatus: 'Registered', connectionStatus: 'Not Connected', isEnabled: true,
    });
  }

  const projectRepo = manager.getRepository(Project);
  for (let i = 0; i < 10; i++) {
    const builder = builders[i % builders.length];
    await findOrCreate<Project>(manager, Project, { name: `Demo Riverfront Project ${i + 1}` }, { name: `Demo Riverfront Project ${i + 1}`, code: `DEMO-P-${String(i + 1).padStart(3, '0')}`, description: 'Development project record for scoped handover testing.', builderId: builder.id, organisationId: builder.organisationId ?? null, status: 'Active' });
  }
  const taskRepo = manager.getRepository(MaintenanceTask);
  const taskAssignmentRepo = manager.getRepository(MaintenanceTaskAssignment);
  for (let i = 0; i < societies.length; i++) {
    const society = societies[i];
    const tower = towers.find((t) => t.societyId === society.id);
    const staff = await manager.getRepository(StaffAssignment).findOne({ where: { societyId: society.id, deletedAt: IsNull() } });
    const showcaseStatus = i === 1 ? 'Completed' : i === 2 ? 'Verified' : i % 3 === 0 ? 'Assigned' : 'Open';
    const showcaseProgress = showcaseStatus === 'Verified' || showcaseStatus === 'Completed' ? 100 : showcaseStatus === 'Assigned' ? 25 : 0;
    const task = await findOrCreate<MaintenanceTask>(manager, MaintenanceTask, { title: `Demo pump inspection ${i + 1}`, societyId: society.id }, { societyId: society.id, towerId: tower?.id ?? null, title: `Demo pump inspection ${i + 1}`, description: 'Scheduled development maintenance task; no live telemetry implied.', priority: i % 3 === 0 ? 'High' : 'Normal', status: showcaseStatus, progressPercent: showcaseProgress });
    if (task.createdBy === MARKER && (task.status !== showcaseStatus || task.progressPercent !== showcaseProgress)) { task.status = showcaseStatus; task.progressPercent = showcaseProgress; await taskRepo.save(task); }
    if (staff) await findOrCreate<MaintenanceTaskAssignment>(manager, MaintenanceTaskAssignment, { taskId: task.id, staffAssignmentId: staff.id }, { taskId: task.id, staffAssignmentId: staff.id, assignedByUserId: staff.userId });
    if (staff && (showcaseStatus === 'Completed' || showcaseStatus === 'Verified')) {
      await findOrCreate<MaintenanceTaskProgress>(manager, MaintenanceTaskProgress, { taskId: task.id, status: showcaseStatus }, { taskId: task.id, status: showcaseStatus, progressPercent: 100, note: 'Development showcase completion record', changedByUserId: staff.userId });
      await findOrCreate<MaintenanceTaskCompletion>(manager, MaintenanceTaskCompletion, { taskId: task.id }, { taskId: task.id, completedByUserId: staff.userId, verificationStatus: showcaseStatus === 'Verified' ? 'Verified' : 'Pending', verifiedByUserId: showcaseStatus === 'Verified' ? staff.userId : null, verifiedAt: showcaseStatus === 'Verified' ? new Date() : null, notes: 'Development showcase completion; no live telemetry implied.' });
    }
    await findOrCreate<SocietyNotice>(manager, SocietyNotice, { societyId: society.id, title: `Water maintenance notice ${i + 1}` }, { societyId: society.id, authorUserId: staff?.userId ?? 'demo-seed', title: `Water maintenance notice ${i + 1}`, body: 'Planned maintenance notice for development inspection only.', status: 'Published', publishedAt: new Date() });
    await findOrCreate<Invitation>(manager, Invitation, { email: `invite-${i + 1}@demo.saark.local`, societyId: society.id, role: i % 2 === 0 ? 'technician' : 'staff' }, { tokenHash: crypto.createHash('sha256').update(`${MARKER}:staff-invite:${society.id}`).digest('hex'), email: `invite-${i + 1}@demo.saark.local`, mobile: '', distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id, companyName: society.name, role: i % 2 === 0 ? 'technician' : 'staff', expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), status: 'Pending' });
    const flat = flats.find((f) => f.towerId === tower?.id);
    if (flat) {
      const complaintStatus = ['Submitted', 'Assigned', 'In Progress', 'Resolved', 'Verified'][i % 5];
      const complaint = await findOrCreate<Complaint>(manager, Complaint, { residentId: `demo-complaint-${i + 1}`, description: `Demo complaint ${i + 1}` }, { societyId: society.id, towerId: tower?.id, flatId: flat.id, residentId: `demo-complaint-${i + 1}`, residentName: `Demo Resident Complaint ${i + 1}`, category: i % 2 === 0 ? 'Water supply' : 'Equipment', description: `Demo complaint ${i + 1}`, priority: i % 3 === 0 ? 'High' : 'Normal', status: complaintStatus, assignedToUserId: ['Assigned', 'In Progress', 'Resolved', 'Verified'].includes(complaintStatus) ? staff?.userId ?? null : null, resolutionNotes: ['Resolved', 'Verified'].includes(complaintStatus) ? 'Development showcase resolution record.' : null, escalationLevel: 'Society' });
      if (complaint.createdBy === MARKER && complaint.status !== complaintStatus) { complaint.status = complaintStatus; await manager.getRepository(Complaint).save(complaint); }
    }
    await findOrCreate<AuditLog>(manager, AuditLog, { entityType: 'society', entityId: society.id, actionType: 'DEMO_ACTIVITY' }, { entityType: 'society', entityId: society.id, actionType: 'DEMO_ACTIVITY', userName: 'demo-seed', societyId: society.id, updatedValues: JSON.stringify({ marker: MARKER, message: 'Development activity record' }) });
  }
  const handoverRequester = await manager.getRepository(User).findOne({ where: { email: 'distributor1@demo.saark.local' } });
  const handoverProjects = await projectRepo.find({ where: { createdBy: MARKER }, order: { createdAt: 'ASC' } });
  if (handoverRequester && handoverProjects.length >= 3) {
    const pendingProject = handoverProjects[0];
    const completedProject = handoverProjects[1];
    const pendingTarget = builders.find((b) => b.id !== pendingProject.builderId && b.distributorId === distributors[0].id);
    const completedTarget = builders.find((b) => b.id !== completedProject.builderId && b.distributorId === distributors[0].id);
    if (pendingTarget && pendingProject.builderId !== pendingTarget.id) {
      await findOrCreate<ProjectHandoverRequest>(manager, ProjectHandoverRequest, { idempotencyKey: `${MARKER}:handover:pending` }, { projectId: pendingProject.id, sourceOrganisationId: pendingProject.organisationId, sourceBuilderId: pendingProject.builderId, targetOrganisationId: null, targetBuilderId: pendingTarget.id, requestedByUserId: handoverRequester.id, status: 'Pending', reason: 'Development showcase pending acceptance.', idempotencyKey: `${MARKER}:handover:pending` });
    }
    if (completedTarget && completedProject.builderId !== completedTarget.id) {
      const request = await findOrCreate<ProjectHandoverRequest>(manager, ProjectHandoverRequest, { idempotencyKey: `${MARKER}:handover:completed` }, { projectId: completedProject.id, sourceOrganisationId: completedProject.organisationId, sourceBuilderId: completedProject.builderId, targetOrganisationId: null, targetBuilderId: completedTarget.id, requestedByUserId: handoverRequester.id, acceptedByUserId: handoverRequester.id, status: 'Completed', reason: 'Development showcase completed handover.', idempotencyKey: `${MARKER}:handover:completed`, acceptedAt: new Date(), completedAt: new Date() });
      await findOrCreate<ProjectHandoverHistory>(manager, ProjectHandoverHistory, { handoverRequestId: request.id, entityId: completedProject.id }, { id: crypto.randomUUID(), handoverRequestId: request.id, entityType: 'project', entityId: completedProject.id, beforeOwnerType: 'builder', beforeOwnerId: completedProject.builderId, afterOwnerType: 'builder', afterOwnerId: completedTarget.id, changedByUserId: handoverRequester.id, auditSnapshot: JSON.stringify({ marker: MARKER, showcase: true }) });
      if (completedProject.createdBy === MARKER) { completedProject.builderId = completedTarget.id; await projectRepo.save(completedProject); }
    }
  }
  const invitationRepo = manager.getRepository(Invitation);
  const invitationStates = [
    { suffix: 'accepted', status: 'Accepted', expiresAt: new Date(Date.now() + 86400000), usedAt: new Date(Date.now() - 86400000), acceptedAt: new Date(Date.now() - 86400000) },
    { suffix: 'expired', status: 'Expired', expiresAt: new Date(Date.now() - 86400000), expiredAt: new Date(Date.now() - 86400000), stateChangedAt: new Date(Date.now() - 86400000) },
    { suffix: 'revoked', status: 'Revoked', expiresAt: new Date(Date.now() + 86400000), revokedAt: new Date(), stateChangedAt: new Date(), revokedByUserId: handoverRequester?.id ?? null },
  ];
  for (const state of invitationStates) {
    const society = societies[0];
    await findOrCreate<Invitation>(manager, Invitation, { email: `showcase-${state.suffix}@demo.saark.local`, societyId: society.id, role: 'technician' }, { tokenHash: crypto.createHash('sha256').update(`${MARKER}:showcase-invite:${state.suffix}`).digest('hex'), email: `showcase-${state.suffix}@demo.saark.local`, mobile: '', distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id, companyName: society.name, role: 'technician', expiresAt: state.expiresAt, usedAt: state.usedAt ?? null, status: state.status, acceptedAt: state.acceptedAt ?? null, expiredAt: state.expiredAt ?? null, revokedAt: state.revokedAt ?? null, stateChangedAt: state.stateChangedAt ?? null, revokedByUserId: state.revokedByUserId ?? null });
  }
  const devices = await deviceRepo.find({ where: { createdBy: MARKER } });
  for (let i = 0; i < devices.length; i++) {
    const device = devices[i];
    const tower = towers.find((t) => t.id === device.towerId);
    const society = societies.find((s) => s.id === tower?.societyId);
    const actor = society ? await manager.getRepository(StaffAssignment).findOne({ where: { societyId: society.id, deletedAt: IsNull() } }) : null;
    if (actor && society) await findOrCreate<EquipmentLifecycleHistory>(manager, EquipmentLifecycleHistory, { deviceId: device.id, eventType: 'Registered' }, { deviceId: device.id, eventType: 'Registered', toSocietyId: society.id, toTowerId: tower?.id ?? null, performedByUserId: actor.userId, notes: 'Development equipment registration; no telemetry generated.' });
  }
}

async function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error(`Database not found: ${DB_PATH}`);
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seed refuses to run in production');
  await source.initialize();
  try {
    await source.transaction(async (manager) => {
      if (process.argv.includes('--cleanup')) {
        if (!process.argv.includes('--confirm-demo-cleanup')) throw new Error('Cleanup requires --confirm-demo-cleanup');
        await cleanup(manager);
      } else {
        await seed(manager);
      }
    });
    if (!process.argv.includes('--cleanup')) {
      const newCredentials = credentials.filter((item) => item.password);
      const lines = ['# Local demo credentials (generated by Task 0)', '', 'Passwords are development-only and generated deterministically for this seed marker.', ''];
      for (const item of newCredentials) lines.push(`- ${item.email} | username: ${item.username} | password: ${item.password} | ${item.role} | ${item.scope} | ${item.dashboard}`);
      if (!fs.existsSync(CREDENTIALS_PATH)) fs.writeFileSync(CREDENTIALS_PATH, lines.join('\n') + '\n', { encoding: 'utf8', flag: 'w' });
      else if (newCredentials.length) fs.appendFileSync(CREDENTIALS_PATH, `\n## Additional accounts\n${lines.slice(4).join('\n')}\n`, { encoding: 'utf8' });
      console.log(`Demo seed complete. Credentials reference updated: ${CREDENTIALS_PATH}`);
    } else console.log('Demo cleanup complete. Only rows marked with the demo seed marker were targeted.');
  } finally { await source.destroy(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

type ObjectLiteral = Record<string, any>;
