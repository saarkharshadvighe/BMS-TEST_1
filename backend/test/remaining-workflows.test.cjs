require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
const fixture = require('./helpers/isolated-db.cjs').useIsolatedDatabase('foundation');
const test = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const { StaffService } = require('../dist/staff/staff.service');
const { ComplaintsService } = require('../dist/complaints/complaints.service');
const { ProjectHandoverService } = require('../dist/projects/project-handover.service');
const { MaintenanceService } = require('../dist/maintenance/maintenance.service');
const { NoticesService } = require('../dist/notices/notices.service');
const { EquipmentHistoryService } = require('../dist/equipment-history/equipment-history.service');
const { AuthService } = require('../dist/auth/auth.service');
const bcrypt = require('bcryptjs');

const admin = (role, extra = {}) => ({ userId: 'admin-1', username: 'admin', email: 'admin@test', fullName: 'Admin', activeAssignment: { id: 'a1', role, distributorId: 'dist-1', organisationId: null, builderId: null, societyId: null, towerId: null, flatId: null, ...extra }, assignments: [] , workspace: { portal: 'distributor', assignmentId: 'a1' } });

test('remaining foundation tables and invitation Society scope exist', async (t) => {
  const db = new sqlite3.Database(fixture, sqlite3.OPEN_READONLY);
  const tables = await new Promise((resolve, reject) => db.all("SELECT name FROM sqlite_master WHERE type='table'", (e, rows) => e ? reject(e) : resolve(rows.map((r) => r.name))));
  for (const table of ['maintenance_tasks', 'maintenance_task_assignments', 'maintenance_task_progress', 'maintenance_task_completions', 'society_head_appointments', 'society_notices', 'equipment_lifecycle_history']) assert.ok(tables.includes(table), table);
  const columns = await new Promise((resolve, reject) => db.all('PRAGMA table_info(invitations)', (e, rows) => e ? reject(e) : resolve(rows.map((r) => r.name))));
  assert.ok(columns.includes('society_id'));
  db.close();
});

test('StaffService rejects assignment outside the active distributor', async () => {
  const service = new StaffService(
    { findOne: async () => null, find: async () => [], create: (v) => v, save: async (v) => ({ id: 'staff-1', ...v }) },
    { findOne: async () => ({ id: 'u1' }) },
    { findOne: async () => ({ id: 'soc-1', distributorId: 'other-dist', organisationId: null, builderId: null }) },
    { log: async () => {} },
  );
  await assert.rejects(() => service.assign(admin('distributor_admin'), { userId: 'u1', societyId: 'soc-1', role: 'staff' }), /Access denied/);
});

test('complaint verification requires a prior Resolved state', async () => {
  const complaint = { id: 'c1', societyId: 'soc-1', status: 'In Progress', residentId: 'resident-1' };
  const service = new ComplaintsService(
    { findOne: async () => complaint, save: async (v) => v },
    { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: 'dist-1' }) },
    { findOne: async () => ({ id: 'tower-1' }) }, { findOne: async () => ({ id: 'flat-1' }) },
    { findOne: async () => null }, { log: async () => {} }, { findOne: async () => null }, { findOne: async () => null },
  );
  await assert.rejects(() => service.updateStatus(admin('society_admin', { societyId: 'soc-1' }), 'c1', 'Verified'), /resolved/);
});

test('Project Handover request rejects a foreign target and accepts an idempotency key', async () => {
  const service = new ProjectHandoverService(
    { findOne: async () => null, create: (v) => v, save: async (v) => v, createQueryBuilder: () => ({ where() { return this; }, orderBy() { return this; }, getMany: async () => [] }) },
    {},
    { findOne: async () => ({ id: 'p1', organisationId: 'org-1', builderId: null, deletedAt: null }) },
    { findOne: async ({where}) => ({ id: where.id, distributorId: where.id === 'org-1' ? 'dist-1' : 'other-dist', deletedAt: null }) },
    { findOne: async () => null },
    {}, { log: async () => {} },
  );
  await assert.rejects(() => service.request(admin('distributor_admin'), { projectId: 'p1', targetOrganisationId: 'org-2', idempotencyKey: 'key-1' }), /outside the network/);
});

test('maintenance creation rejects a resident scope', async () => {
  const service = new MaintenanceService({}, {}, {}, {}, {}, { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: 'dist-1', builderId: null }) }, {});
  await assert.rejects(() => service.create(admin('viewer', { societyId: 'soc-1' }), { societyId: 'soc-1', title: 'Restricted' }), /Staff must use assigned task permissions/);
});

test('notices reject a Society outside the authenticated network', async () => {
  const service = new NoticesService({}, { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: 'other-dist', builderId: null }) }, {});
  await assert.rejects(() => service.list(admin('distributor_admin'), 'soc-1'), /Access denied/);
});

test('equipment history delegates device authorization before reading history', async () => {
  const service = new EquipmentHistoryService({}, { findOne: async () => { throw new Error('Access denied to this device'); } }, {});
  await assert.rejects(() => service.list(admin('distributor_admin'), 'device-outside-scope'), /Access denied/);
});

test('staff portal login returns a Society-scoped staff workspace', async () => {
  const passwordHash = await bcrypt.hash('StaffPass!123', 4);
  const user = { id: 'staff-user', username: 'staff.demo', email: 'staff.demo@test', fullName: 'Demo Technician', isEnabled: true, passwordHash, assignments: [{ id: 'assignment-1', role: 'technician', distributorId: 'dist-1', organisationId: null, builderId: null, societyId: 'soc-1', towerId: null, flatId: null, isEnabled: true, deletedAt: null }] };
  const service = new AuthService({ createQueryBuilder: () => ({ leftJoinAndSelect() { return this; }, where() { return this; }, andWhere() { return this; }, getOne: async () => user }) }, { sign: (payload) => JSON.stringify(payload) }, { log: async () => {} }, { find: async () => [] });
  const result = await service.login('staff.demo', 'StaffPass!123', 'staff');
  assert.equal(result.user.workspace.portal, 'staff');
  assert.equal(result.user.workspace.role, 'technician');
  assert.equal(result.user.workspace.societyId, 'soc-1');
});

test('Handover checks the distributor of the source before creating a request', async () => {
  const service = new ProjectHandoverService({}, {},
    { findOne: async () => ({ id: 'p', builderId: 'b' }) }, {},
    { findOne: async () => ({ id: 'b', distributorId: 'other' }) }, {}, {});
  await assert.rejects(() => service.request(admin('distributor_admin'),
    { projectId: 'p', targetOrganisationId: 'org-1', idempotencyKey: 'fixture' }), /outside the network/);
});

test('Handover directory requires a scoped active assignment', async () => {
  const service = new ProjectHandoverService({
    createQueryBuilder: () => ({ where() { return this; }, orderBy() { return this; } }),
  }, {}, {}, {}, {}, {}, {});
  await assert.rejects(() => service.list(admin('distributor_admin', { distributorId: null })), /No active handover workspace/);
});
