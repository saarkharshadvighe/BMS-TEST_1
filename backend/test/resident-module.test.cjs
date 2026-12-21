// Resident module (2026-12-21): sign-up with society code, email after commit,
// Society Head notification and decisions, password reset, resident-only tank view
// and resident issues. Uses a real in-memory SQLite database (no mocked repositories).
require('reflect-metadata');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { DataSource } = require('typeorm');
const { APP_ENTITIES } = require('../dist/database/entities');
const { User } = require('../dist/users/entities/user.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Flat } = require('../dist/flats/entities/flat.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { Complaint } = require('../dist/complaints/entities/complaint.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { PasswordResetCode } = require('../dist/auth/entities/password-reset-code.entity');
const { ResidentialService } = require('../dist/residential/residential.service');
const { PasswordResetService } = require('../dist/auth/password-reset.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { ComplaintsService } = require('../dist/complaints/complaints.service');
const { NoResidentDeviceAccessGuard } = require('../dist/devices/devices.controller');
const { MailService } = require('../dist/mail/mail.service');
const { ResidentModule1710000010000 } = require('../dist/database/migrations/1710000010000-ResidentModule');

let ds;
const ids = {};
const audit = { entries: [], log: async (e) => { audit.entries.push(e); } };

/** Records mail; `fail` makes every send fail (as an SMTP outage would). */
function fakeMail() {
  const m = {
    fail: false,
    sent: [],
    async sendResidentCode(to, code) {
      if (m.fail) throw new Error('smtp down');
      m.sent.push({ kind: 'code', to, code });
    },
    async sendResidentApprovalRequest(p) {
      if (m.fail) return { sent: false, error: 'smtp down' };
      m.sent.push({ kind: 'head', ...p });
      return { sent: true };
    },
    async sendResidentDecision(p) {
      if (m.fail) return { sent: false, error: 'smtp down' };
      m.sent.push({ kind: 'decision', ...p });
      return { sent: true };
    },
    async sendPasswordResetCode(p) {
      if (m.fail) return { sent: false };
      m.sent.push({ kind: 'reset', ...p });
      return { sent: true };
    },
  };
  return m;
}
const noFirebase = { isConfigured: () => false, createUser: async () => { throw new Error('not used'); }, deleteUser: async () => {}, updatePassword: async () => false };

function residentialService(mail) {
  return new ResidentialService(
    ds.getRepository(ResidentMembership), ds.getRepository(Society), ds.getRepository(Tower),
    ds.getRepository(Flat), ds.getRepository(User), ds, audit, noFirebase, mail,
  );
}
const headUser = (societyId) => ({
  userId: ids.headUserId, username: 'head',
  activeAssignment: { id: 'a-head', role: 'society_admin', societyId },
  workspace: { portal: 'operations', assignmentId: 'a-head', societyId },
  assignments: [{ id: 'a-head', role: 'society_admin', societyId }],
});
const residentUser = (userId, a) => ({
  userId, username: 'resident',
  activeAssignment: { id: 'a-res', role: 'viewer', ...a },
  workspace: { portal: 'residential', assignmentId: 'a-res', ...a },
  assignments: [{ id: 'a-res', role: 'viewer', ...a }],
});

before(async () => {
  ds = new DataSource({ type: 'sqlite', database: ':memory:', entities: APP_ENTITIES, synchronize: true });
  await ds.initialize();
  const dist = await ds.getRepository(Distributor).save({ name: 'Aqua Distribution', ownerName: 'Owner', email: 'd@example.test', contactNumber: '1', isEnabled: true });
  const org = await ds.getRepository(Organisation).save({ name: 'Org', distributorId: dist.id, isEnabled: true });
  const socA = await ds.getRepository(Society).save({ name: 'Green Meadows', city: 'Pune', societyCode: 'SOC-AAA111', organisationId: org.id, distributorId: null, isEnabled: true });
  const socB = await ds.getRepository(Society).save({ name: 'Blue Lagoon', city: 'Pune', societyCode: 'SOC-BBB222', isEnabled: true });
  await ds.getRepository(Society).save({ name: 'Green Valley (disabled)', city: 'Pune', societyCode: 'SOC-CCC333', isEnabled: false });
  const towerA1 = await ds.getRepository(Tower).save({ societyId: socA.id, name: 'Tower A1', isEnabled: true });
  const towerA2 = await ds.getRepository(Tower).save({ societyId: socA.id, name: 'Tower A2', isEnabled: true });
  const towerB1 = await ds.getRepository(Tower).save({ societyId: socB.id, name: 'Tower B1', isEnabled: true });
  const flatA101 = await ds.getRepository(Flat).save({ towerId: towerA1.id, floorNumber: 1, flatNumber: '101', isEnabled: true });
  const flatA102 = await ds.getRepository(Flat).save({ towerId: towerA1.id, floorNumber: 1, flatNumber: '102', isEnabled: true });
  const flatB101 = await ds.getRepository(Flat).save({ towerId: towerB1.id, floorNumber: 1, flatNumber: '101', isEnabled: true });
  const head = await ds.getRepository(User).save({ fullName: 'Head A', email: 'head-a@example.test', username: 'head-a', passwordHash: await bcrypt.hash('Admin-password-123', 4), isEnabled: true });
  await ds.getRepository(UserRoleAssignment).save({ userId: head.id, role: 'society_admin', societyId: socA.id, isEnabled: true });
  Object.assign(ids, { distId: dist.id, socA: socA.id, socB: socB.id, towerA1: towerA1.id, towerA2: towerA2.id, towerB1: towerB1.id, flatA101: flatA101.id, flatA102: flatA102.id, flatB101: flatB101.id, headUserId: head.id });
});

after(async () => { await ds?.destroy(); });

const registration = (over = {}) => ({
  societyId: ids.socA, societyCode: 'soc-aaa111', towerId: ids.towerA1, flatId: ids.flatA101,
  residentType: 'Owner', fullName: 'New Resident', email: 'New.Resident@Example.test', mobile: '9876543210',
  password: 'Water-tank-42', ...over,
});

test('migration 1710000010000 is additive and idempotent on an existing complaints table', async () => {
  const qr = ds.createQueryRunner();
  try {
    const m = new ResidentModule1710000010000();
    await m.up(qr);
    await m.up(qr); // second run must not fail
    const cols = (await qr.query(`PRAGMA table_info('complaints')`)).map((c) => c.name);
    assert.ok(cols.includes('title') && cols.includes('location'));
    const tables = (await qr.query(`SELECT name FROM sqlite_master WHERE type='table'`)).map((t) => t.name);
    assert.ok(tables.includes('password_reset_codes'));
  } finally {
    await qr.release();
  }
});

test('society search: case-insensitive partial match, active societies only, no society code', async () => {
  const svc = residentialService(fakeMail());
  const rows = await svc.searchSocieties('GREEN');
  assert.deepEqual(rows.map((r) => r.name), ['Green Meadows']);
  assert.ok(!JSON.stringify(rows).includes('SOC-'), 'society code must not be listed');
  assert.deepEqual(await svc.searchSocieties('g'), [], 'one character returns nothing');
  assert.deepEqual(await svc.searchSocieties('no such place'), []);
  assert.deepEqual((await svc.searchSocieties('50%_')), [], 'LIKE wildcards are escaped');
});

test('registration requires the matching society code', async () => {
  const svc = residentialService(fakeMail());
  await assert.rejects(svc.register(registration({ societyCode: 'SOC-BBB222' })), /society code does not match/i);
  await assert.rejects(svc.register(registration({ societyCode: '' })), /society code does not match/i);
  // Tower from another society is refused.
  await assert.rejects(svc.register(registration({ towerId: ids.towerB1, flatId: ids.flatB101 })), /not found in society/i);
});

test('mail failure does not roll back the saved registration; resend-code works', async () => {
  const mail = fakeMail();
  mail.fail = true;
  const svc = residentialService(mail);
  const res = await svc.register(registration({ email: 'outage@example.test', flatId: ids.flatA102 }));
  assert.equal(res.status, 'Pending Verification');
  assert.equal(res.emailDelivery, 'failed');
  const saved = await ds.getRepository(ResidentMembership).findOne({ where: { id: res.membershipId } });
  assert.ok(saved, 'registration is kept');
  const user = await ds.getRepository(User).findOne({ where: { email: 'outage@example.test' } });
  assert.ok(user.passwordHash && user.passwordHash !== 'Water-tank-42', 'password stored hashed');
  assert.ok(!(await ds.getRepository(UserRoleAssignment).findOne({ where: { userId: user.id } })), 'no access before approval');

  mail.fail = false;
  const generic = await svc.resendVerificationCode('OUTAGE@example.test');
  assert.match(generic.message, /If a registration/);
  assert.equal(mail.sent.filter((m) => m.kind === 'code').length, 1);
  const unknown = await svc.resendVerificationCode('nobody@example.test');
  assert.equal(unknown.message, generic.message, 'same answer for unknown emails');
});

test('full approval flow: verify → Society Head emailed → approve → resident role + email', async () => {
  const mail = fakeMail();
  const svc = residentialService(mail);
  const res = await svc.register(registration());
  assert.equal(res.emailDelivery, 'sent');
  // Duplicate request for the same flat is refused (no second record).
  await assert.rejects(svc.register(registration()), /already exists/i);
  const code = mail.sent.find((m) => m.kind === 'code').code;
  await assert.rejects(svc.verifyEmail('new.resident@example.test', '000000'), /Invalid verification code/);
  const verified = await svc.verifyEmail('new.resident@example.test', code);
  assert.equal(verified.status, 'Pending Approval');
  assert.equal(verified.societyHeadNotified, true);
  const headMail = mail.sent.find((m) => m.kind === 'head');
  assert.equal(headMail.to, 'head-a@example.test', 'only the society\'s own head is emailed');
  assert.equal(headMail.brandName, 'Aqua Distribution', 'distributor network branding');
  assert.equal(headMail.requestId, res.membershipId);
  assert.equal(headMail.flatNumber, '101');

  // A Society Head of another society cannot approve.
  await assert.rejects(svc.approveMembership(headUser(ids.socB), res.membershipId), (e) => e.status === 403);
  // Re-send notification is scoped too.
  await assert.rejects(svc.resendApprovalNotification(headUser(ids.socB), res.membershipId), (e) => e.status === 403);
  const again = await svc.resendApprovalNotification(headUser(ids.socA), res.membershipId);
  assert.equal(again.notified, 1);

  const approved = await svc.approveMembership(headUser(ids.socA), res.membershipId);
  assert.equal(approved.status, 'Approved');
  assert.equal(approved.emailDelivery, 'sent');
  assert.ok(mail.sent.some((m) => m.kind === 'decision' && m.approved === true && m.to === 'new.resident@example.test'));
  const user = await ds.getRepository(User).findOne({ where: { email: 'new.resident@example.test' } });
  const roles = await ds.getRepository(UserRoleAssignment).find({ where: { userId: user.id } });
  assert.equal(roles.length, 1);
  assert.equal(roles[0].role, 'viewer');
  assert.equal(roles[0].flatId, ids.flatA101);
  // Duplicate approval is refused.
  await assert.rejects(svc.approveMembership(headUser(ids.socA), res.membershipId), /not awaiting approval/);
  ids.residentUserId = user.id;
});

test('rejection stores the reason and emails the resident', async () => {
  const mail = fakeMail();
  const svc = residentialService(mail);
  const res = await svc.register(registration({ email: 'reject.me@example.test', flatId: ids.flatA102, password: 'Another-pass-7' }));
  const code = mail.sent.find((m) => m.kind === 'code').code;
  await svc.verifyEmail('reject.me@example.test', code);
  const rejected = await svc.rejectMembership(headUser(ids.socA), res.membershipId, 'Not on the owner list');
  assert.equal(rejected.status, 'Rejected');
  assert.equal(rejected.rejectionReason, 'Not on the owner list');
  const decision = mail.sent.find((m) => m.kind === 'decision');
  assert.equal(decision.approved, false);
  assert.equal(decision.reason, 'Not on the owner list');
});

test('an existing account cannot be claimed through registration without its password', async () => {
  const svc = residentialService(fakeMail());
  await assert.rejects(
    svc.register(registration({ email: 'head-a@example.test', flatId: ids.flatA102 })),
    /operational account/i,
  );
  await assert.rejects(
    svc.register(registration({ email: 'new.resident@example.test', flatId: ids.flatA102, password: 'Wrong-pass-99' })),
    /already exists/i,
  );
});

test('password reset: generic answer, single-use code, attempt limit, policy', async () => {
  const mail = fakeMail();
  const svc = new PasswordResetService(
    ds.getRepository(User), ds.getRepository(PasswordResetCode), ds.getRepository(UserRoleAssignment),
    mail, noFirebase, audit,
  );
  const unknown = await svc.requestReset('nobody@example.test');
  const known = await svc.requestReset('NEW.RESIDENT@example.test');
  assert.equal(unknown.message, known.message, 'same answer whether or not the email exists');
  const code = mail.sent.find((m) => m.kind === 'reset').code;
  const row = await ds.getRepository(PasswordResetCode).findOne({ where: { userId: ids.residentUserId } });
  assert.notEqual(row.codeHash, code, 'only the hash is stored');

  await assert.rejects(svc.resetPassword('new.resident@example.test', code, 'short1'), /8–128 characters/);
  await assert.rejects(svc.resetPassword('new.resident@example.test', '111111', 'New-password-1'), /invalid or has expired/);
  const ok = await svc.resetPassword('new.resident@example.test', code, 'New-password-1');
  assert.equal(ok.reset, true);
  const user = await ds.getRepository(User).findOne({ where: { id: ids.residentUserId } });
  assert.ok(await bcrypt.compare('New-password-1', user.passwordHash));
  await assert.rejects(svc.resetPassword('new.resident@example.test', code, 'New-password-2'), /invalid or has expired/, 'single use');

  // Five wrong attempts burn the code.
  await svc.requestReset('new.resident@example.test');
  const code2 = mail.sent.filter((m) => m.kind === 'reset').pop().code;
  for (let i = 0; i < 5; i++) {
    await assert.rejects(svc.resetPassword('new.resident@example.test', '123123', 'New-password-3'));
  }
  await assert.rejects(svc.resetPassword('new.resident@example.test', code2, 'New-password-3'), /invalid or has expired/);

  // Administrators need 12+ characters.
  await svc.requestReset('head-a@example.test');
  const code3 = mail.sent.filter((m) => m.kind === 'reset').pop().code;
  await assert.rejects(svc.resetPassword('head-a@example.test', code3, 'Short-pass1'), /12–128/);
});

test('resident tanks: only own tower (and own flat), resident fields only', async () => {
  const devRepo = ds.getRepository(Device);
  const base = { slaveAddress: '01', fetchingInterval: 1000, dataAddress: '0', registerCount: 10, isEnabled: true, macAddress: 'AA:BB:CC:DD:EE:FF', topicDeviceId: 'SE-2026120105' };
  const towerWide = await devRepo.save({ ...base, towerId: ids.towerA1, name: 'Roof controller', locationLabel: 'Roof' });
  const ownFlat = await devRepo.save({ ...base, towerId: ids.towerA1, flatId: ids.flatA101, name: 'Flat 101 tank' });
  const otherFlat = await devRepo.save({ ...base, towerId: ids.towerA1, flatId: ids.flatA102, name: 'Flat 102 tank' });
  const otherTower = await devRepo.save({ ...base, towerId: ids.towerA2, name: 'A2 controller' });
  const otherSociety = await devRepo.save({ ...base, towerId: ids.towerB1, name: 'B controller' });
  const disabled = await devRepo.save({ ...base, towerId: ids.towerA1, name: 'Disabled', isEnabled: false });

  const svc = new DevicesService(devRepo, ds.getRepository(Tower), ds.getRepository(Society), ds.getRepository(Organisation), ds.getRepository(Distributor), ds, audit, {});
  const asked = [];
  // Stand-in for the live tank calculation: it returns the full technical payload,
  // which the resident view must strip.
  svc.getTanksDashboard = async (_user, id) => {
    asked.push(id);
    return {
      device: { id, macAddress: 'AA:BB:CC:DD:EE:FF', topicDeviceId: 'SE-2026120105' },
      connectionStatus: 'Connected',
      lastSuccessAt: '2026-12-21T10:00:00.000Z',
      tanks: [{
        slotNumber: 1, tankName: 'Overhead Tank', sensorType: 'Ultrasonic', capacityLiters: 10000,
        levelPercent: 60, isOnline: true, isStale: false, isSimulated: false, relayModeRegAddress: 255,
        settings: { tankHeightCm: 200 }, updatedAt: '2026-12-21T10:00:00.000Z',
      }],
    };
  };
  const me = residentUser(ids.residentUserId, { societyId: ids.socA, towerId: ids.towerA1, flatId: ids.flatA101 });
  const view = await svc.getResidentTanks(me);
  assert.deepEqual(asked.sort(), [towerWide.id, ownFlat.id].sort());
  for (const bad of [otherFlat.id, otherTower.id, otherSociety.id, disabled.id]) assert.ok(!asked.includes(bad));
  assert.equal(view.towerName, 'Tower A1');
  assert.equal(view.tanks.length, 2);
  const json = JSON.stringify(view);
  for (const secret of ['AA:BB:CC', 'SE-2026120105', towerWide.id, ownFlat.id, 'slotNumber', 'relayModeRegAddress', 'sensorType', 'settings', 'macAddress']) {
    assert.ok(!json.includes(secret), `${secret} must not reach residents`);
  }
  const t = view.tanks[0];
  assert.deepEqual(Object.keys(t).sort(), ['availableLiters', 'capacityLiters', 'isStale', 'key', 'lastUpdated', 'levelPercent', 'location', 'name', 'status']);
  assert.equal(t.availableLiters, 6000);
  assert.equal(t.status, 'Normal');

  // Non-residents and incomplete scopes are refused.
  await assert.rejects(svc.getResidentTanks(headUser(ids.socA)), (e) => e.status === 403);
  await assert.rejects(svc.getResidentTanks(residentUser('x', { societyId: ids.socA, towerId: ids.towerB1, flatId: ids.flatB101 })), (e) => e.status === 403);
});

test('resident tank status mapping covers every state without inventing values', () => {
  const dev = { id: 'd1', locationLabel: null };
  const ok = { connectionStatus: 'Connected' };
  const off = { connectionStatus: 'Not Connected' };
  const tank = (o) => ({ slotNumber: 1, tankName: 'T', capacityLiters: 1000, isOnline: true, isStale: false, isSimulated: false, ...o });
  const s = (o, d = ok) => DevicesService.toResidentTank(dev, tank(o), d);
  assert.equal(s({ levelPercent: 90 }).status, 'Full');
  assert.equal(s({ levelPercent: 20 }).status, 'Low');
  assert.equal(s({ levelPercent: 0 }).status, 'Empty');
  assert.equal(s({ levelPercent: 50 }).status, 'Normal');
  assert.equal(s({ levelPercent: null }).status, 'No data');
  assert.equal(s({ levelPercent: null }, off).status, 'Offline');
  const stale = s({ levelPercent: 40, isOnline: false, isStale: true });
  assert.equal(stale.status, 'Stale');
  assert.equal(stale.isStale, true);
  assert.equal(stale.levelPercent, 40, 'last known level is kept and flagged');
  const sim = s({ levelPercent: 70, isSimulated: true });
  assert.equal(sim.status, 'Unavailable');
  assert.equal(sim.levelPercent, null, 'simulated readings are never shown to residents');
  const noCap = s({ levelPercent: 50, capacityLiters: 0 });
  assert.equal(noCap.capacityLiters, null);
  assert.equal(noCap.availableLiters, null);
});

test('residents are blocked from the technical device API', () => {
  const guard = new NoResidentDeviceAccessGuard();
  const ctx = (role) => ({ switchToHttp: () => ({ getRequest: () => ({ user: { activeAssignment: { role } } }) }) });
  assert.throws(() => guard.canActivate(ctx('viewer')), (e) => e.status === 403);
  assert.equal(guard.canActivate(ctx('society_admin')), true);
  assert.equal(guard.canActivate(ctx('super_admin')), true);
});

test('resident issues: title + category required, own issues only, Society Head filters and pages', async () => {
  const svc = new ComplaintsService(
    ds.getRepository(Complaint), ds.getRepository(Society), ds.getRepository(Tower), ds.getRepository(Flat),
    ds.getRepository(ResidentMembership), audit, ds.getRepository(UserRoleAssignment),
  );
  const me = residentUser(ids.residentUserId, { societyId: ids.socA, towerId: ids.towerA1, flatId: ids.flatA101 });
  await assert.rejects(svc.create(me, { category: 'Water Tank', description: 'Low pressure' }), /title is required/);
  await assert.rejects(svc.create(me, { title: 'x', category: 'Made up', description: 'y' }), /valid issue category/);
  // Society/tower/flat from the request body are ignored for residents.
  const created = await svc.create(me, {
    title: 'No water on 1st floor', category: 'Water Supply', description: 'Since morning', location: 'Kitchen',
    societyId: ids.socB, towerId: ids.towerB1, flatId: ids.flatB101,
  });
  assert.equal(created.societyId, ids.socA);
  assert.equal(created.towerId, ids.towerA1);
  assert.equal(created.status, 'Submitted');
  assert.equal(created.title, 'No water on 1st floor');
  // Another society's issue.
  await ds.getRepository(Complaint).save({ societyId: ids.socB, towerId: ids.towerB1, flatId: ids.flatB101, residentId: 'someone-else', residentName: 'other@example.test', title: 'B issue', category: 'Parking', description: 'z', status: 'Submitted' });

  const mine = await svc.findAll(me);
  assert.ok(mine.every((c) => c.residentId === ids.residentUserId));
  assert.equal(mine.length, 1);
  await assert.rejects(svc.updateStatus(me, created.id, 'Resolved'), (e) => e.status === 403);

  const headA = headUser(ids.socA);
  const page = await svc.findAll(headA, undefined, undefined, { page: 1, limit: 10, search: 'NEW.RESIDENT', category: 'Water Supply', towerId: ids.towerA1 });
  assert.equal(page.total, 1);
  assert.equal(page.items[0].residentEmail, 'new.resident@example.test');
  assert.equal(page.items[0].societyName, 'Green Meadows');
  assert.equal(page.items[0].towerName, 'Tower A1');
  assert.equal(page.items[0].flatNumber, '101');
  const none = await svc.findAll(headA, undefined, undefined, { page: 1, search: 'other@example' });
  assert.equal(none.total, 0, 'other societies stay hidden even when searched');
  await assert.rejects(svc.findAll(headA, ids.socB), (e) => e.status === 403);
  const updated = await svc.updateStatus(headA, created.id, 'In Progress', 'Plumber assigned');
  assert.equal(updated.status, 'In Progress');
  assert.equal(updated.resolutionNotes, 'Plumber assigned');
  await assert.rejects(svc.updateStatus(headUser(ids.socB), created.id, 'Resolved'), (e) => e.status === 403);
});

test('email templates escape user-supplied text', async () => {
  const svc = new MailService();
  const sent = [];
  svc.transporter = { sendMail: async (m) => { sent.push(m); return { accepted: [m.to] }; } };
  const r = await svc.sendResidentDecision({ to: 'r@example.test', brandName: 'Brand', approved: false, societyName: '<b>Soc</b>', flatNumber: '101', reason: '<script>alert(1)</script>' });
  assert.equal(r.sent, true);
  assert.ok(!sent[0].html.includes('<script>'));
  assert.ok(sent[0].html.includes('&lt;script&gt;'));
  const head = await svc.sendResidentApprovalRequest({ to: 'h@example.test', brandName: 'Brand', residentEmail: 'a@example.test', societyName: 'S', towerName: 'T', flatNumber: '1', requestId: 'req-1', requestedAt: new Date() });
  assert.equal(head.sent, true);
  assert.equal(sent[1].subject, 'New Resident Registration Approval Required – Brand');
  assert.ok(sent[1].html.includes('/#/society-head'), 'links to the signed-in panel');
  assert.ok(!/approve\?|token=/i.test(sent[1].html), 'no one-click approve link');
});
