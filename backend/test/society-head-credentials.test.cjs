require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
// Owner rules (2026-12-19): Society Heads are appointed WITH CREDENTIALS by the
// Organisation / Builder that owns the society (no invitation link), must
// change the temporary password before anything else, one active Head per
// society; Sub-organisations / Sub-builders are records managed by their parent.
// Real HTTP, real JWT and guards, temporary database copy.
require('./helpers/isolated-db.cjs').useIsolatedDatabase('society-head-credentials');

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('../dist/app.module');
const { MailService } = require('../dist/mail/mail.service');

const RUN = `shc-${Date.now()}`;
const PASSWORD = 'Society-Head-Credentials-2026';
const TEMP = 'Temporary-Pass-2026!';
const id = (name) => `${RUN}-${name}`;
let app;
let baseUrl;
let ds;
const tokens = {};

async function http(method, route, token, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try { payload = await res.json(); } catch { /* empty body */ }
  return { status: res.status, payload };
}
const login = (email, password, portal) => http('POST', '/auth/login', null, { usernameOrEmail: email, password, portal });
const appoint = (token, societyKey, key, extra = {}) => http('POST', `/societies/${id(societyKey)}/appoint-head`, token, {
  fullName: `Head ${key}`, email: `${RUN}-head-${key}@heads.test`, mobile: '9000000000', temporaryPassword: TEMP, ...extra,
});

test.before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  ds = app.get(DataSource);
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));

  // Network: Org → Sub-org; Org → Builder → Sub-builder; Org → Sibling builder.
  await save('Distributor', { id: id('dist'), name: `${RUN} Network`, ownerName: 'Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Organisation', { id: id('org'), distributorId: id('dist'), name: `${RUN} Org`, isEnabled: true });
  await save('Organisation', { id: id('suborg'), distributorId: id('dist'), parentOrganisationId: id('org'), name: `${RUN} Sub-org`, isEnabled: true });
  await save('Builder', { id: id('builder'), distributorId: id('dist'), organisationId: id('org'), name: `${RUN} Builder`, isEnabled: true });
  await save('Builder', { id: id('subbuilder'), distributorId: id('dist'), organisationId: id('org'), parentBuilderId: id('builder'), name: `${RUN} Sub-builder`, isEnabled: true });
  await save('Builder', { id: id('sibling'), distributorId: id('dist'), organisationId: id('org'), name: `${RUN} Sibling`, isEnabled: true });
  for (const [key, parent] of Object.entries({
    sub: { builderId: id('subbuilder') },
    sibling: { builderId: id('sibling') },
    suborg: { organisationId: id('suborg') },
  })) {
    await save('Society', { id: id(`soc-${key}`), name: `${RUN} ${key} Society`, societyCode: `${key.toUpperCase()}${Date.now() % 100000}`, distributorId: id('dist'), isEnabled: true, ...parent });
    await save('Tower', { id: id(`tower-${key}`), societyId: id(`soc-${key}`), name: 'Wing A', isEnabled: true });
    await save('Flat', { id: id(`flat-${key}`), towerId: id(`tower-${key}`), floorNumber: 1, flatNumber: '101', isEnabled: true });
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const sessions = {
    dist: { role: 'distributor_admin', distributorId: id('dist') },
    org: { role: 'organisation_admin', organisationId: id('org') },
    builder: { role: 'builder_admin', organisationId: id('org'), builderId: id('builder') },
  };
  for (const [key, scope] of Object.entries(sessions)) {
    const email = `${RUN}-${key}@heads.test`.toLowerCase();
    const u = await save('User', { fullName: `Admin ${key}`, email, username: email, passwordHash, isEnabled: true, emailVerified: true });
    await save('UserRoleAssignment', { userId: u.id, isEnabled: true, ...scope });
    const res = await login(email, PASSWORD, 'distributor');
    assert.equal(res.status, 201, `${key} login: ${JSON.stringify(res.payload)}`);
    tokens[key] = res.payload.accessToken;
  }
});

test.after(async () => { if (app) await app.close(); });

test('Organisation admin appoints a Head for a society under its sub-builder: credentials email with the login URL; password never returned or logged', async () => {
  MailService.testOutbox.length = 0;
  const res = await appoint(tokens.org, 'soc-sub', 'one');
  assert.equal(res.status, 201, JSON.stringify(res.payload));
  assert.equal(res.payload.emailStatus, 'sent');
  assert.ok(!JSON.stringify(res.payload).includes(TEMP), 'the temporary password is not returned');

  const mail = MailService.testOutbox.at(-1);
  assert.deepEqual(mail.to, [`${RUN}-head-one@heads.test`.toLowerCase()]);
  assert.match(mail.text, /#\/society-head/);
  assert.match(mail.text, new RegExp(`${RUN} sub Society`));
  assert.match(mail.subject, new RegExp(`^${RUN} Network — Your Society Head account$`));

  const head = await ds.getRepository('User').findOne({ where: { email: `${RUN}-head-one@heads.test`.toLowerCase() } });
  assert.equal(head.mustChangePassword, true);
  assert.notEqual(head.passwordHash, TEMP);
  const assignments = await ds.getRepository('UserRoleAssignment').find({ where: { userId: head.id } });
  assert.deepEqual(assignments.map((a) => [a.role, a.societyId]), [['society_admin', id('soc-sub')]]);
  const logs = await ds.query('SELECT updated_values FROM audit_logs WHERE entity_id = ?', [id('soc-sub')]);
  assert.ok(logs.length > 0);
  assert.ok(logs.every((l) => !String(l.updated_values).includes(TEMP)), 'the password is not in the audit log');
});

test('Who may appoint: Builder admin not for a sibling builder\'s society (403); Distributor only views (403); weak password 400', async () => {
  assert.equal((await appoint(tokens.builder, 'soc-sibling', 'sib')).status, 403);
  assert.equal((await appoint(tokens.dist, 'soc-suborg', 'dist')).status, 403);
  const weak = await appoint(tokens.org, 'soc-suborg', 'weak', { temporaryPassword: 'short' });
  assert.equal(weak.status, 400);
  assert.match(weak.payload.message, /at least 12 characters/);
  const view = await http('GET', `/societies/${id('soc-sub')}/head-status`, tokens.dist);
  assert.equal(view.status, 200);
  assert.equal(view.payload.status, 'Active');
});

test('The Head must change the temporary password before any other call (403, then 200)', async () => {
  const email = `${RUN}-head-one@heads.test`;
  const first = await login(email, TEMP, 'society_head');
  assert.equal(first.status, 201, JSON.stringify(first.payload));
  assert.equal(first.payload.mustChangePassword, true);
  const token = first.payload.accessToken;

  const blocked = await http('GET', `/societies/${id('soc-sub')}`, token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.payload.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await http('GET', '/auth/me', token)).status, 200);

  assert.equal((await http('POST', '/auth/change-password', token, { currentPassword: TEMP, newPassword: 'short' })).status, 400);
  assert.equal((await http('POST', '/auth/change-password', token, { currentPassword: TEMP, newPassword: TEMP })).status, 400);
  assert.equal((await http('POST', '/auth/change-password', token, { currentPassword: 'wrong-password-123', newPassword: 'My-Own-Head-Pass-1' })).status, 400);
  const changed = await http('POST', '/auth/change-password', token, { currentPassword: TEMP, newPassword: 'My-Own-Head-Pass-1' });
  assert.equal(changed.status, 201, JSON.stringify(changed.payload));

  const allowed = await http('GET', `/societies/${id('soc-sub')}`, token);
  assert.equal(allowed.status, 200, JSON.stringify(allowed.payload));
  const again = await login(email, 'My-Own-Head-Pass-1', 'society_head');
  assert.equal(again.payload.mustChangePassword, false);
});

test('One active Head per society: 409 without confirmation; replacing disables the old Head; reset password issues a new temporary one', async () => {
  const conflict = await appoint(tokens.builder, 'soc-sub', 'two');
  assert.equal(conflict.status, 409);
  assert.equal(conflict.payload.code, 'HEAD_EXISTS');

  const replaced = await appoint(tokens.builder, 'soc-sub', 'two', { replace: true });
  assert.equal(replaced.status, 201, JSON.stringify(replaced.payload));
  assert.equal(replaced.payload.replaced, true);
  const active = await ds.getRepository('UserRoleAssignment').find({ where: { societyId: id('soc-sub'), role: 'society_admin', isEnabled: true } });
  assert.equal(active.length, 1);
  assert.equal((await login(`${RUN}-head-one@heads.test`, 'My-Own-Head-Pass-1', 'society_head')).status, 401);

  const status = await http('GET', `/societies/${id('soc-sub')}/head-status`, tokens.org);
  assert.equal(status.payload.email, `${RUN}-head-two@heads.test`.toLowerCase());

  MailService.testOutbox.length = 0;
  const reset = await http('POST', `/societies/${id('soc-sub')}/head/reset-password`, tokens.org);
  assert.equal(reset.status, 201, JSON.stringify(reset.payload));
  assert.ok(reset.payload.temporaryPassword.length >= 12);
  assert.match(MailService.testOutbox.at(-1).subject, /password was reset/);
  const relogin = await login(`${RUN}-head-two@heads.test`, reset.payload.temporaryPassword, 'society_head');
  assert.equal(relogin.status, 201);
  assert.equal(relogin.payload.mustChangePassword, true);
  assert.equal((await http('POST', `/societies/${id('soc-sibling')}/head/reset-password`, tokens.builder)).status, 403);
});

test('Parents manage their subs: Org adds a Builder under its sub-org and Societies under its sub-org / sub-builder; Builder edits its sub-builder; others refused', async () => {
  const b = await http('POST', '/builders', tokens.org, { name: `${RUN} Sub-org Builder`, organisationId: id('suborg') });
  assert.equal(b.status, 201, JSON.stringify(b.payload));
  assert.equal(b.payload.organisationId, id('suborg'));

  for (const parent of [{ organisationId: id('suborg') }, { builderId: id('subbuilder') }, { builderId: b.payload.id }]) {
    const soc = await http('POST', '/societies', tokens.org, { name: `${RUN} New ${Object.values(parent)[0]}`, ...parent });
    assert.equal(soc.status, 201, JSON.stringify(soc.payload));
  }
  assert.equal((await http('POST', '/societies', tokens.builder, { name: `${RUN} Not mine`, builderId: id('sibling') })).status, 403);
  assert.equal((await http('POST', '/societies', tokens.builder, { name: `${RUN} Mine`, builderId: id('subbuilder') })).status, 201);

  const edit = await http('PATCH', `/builders/${id('subbuilder')}`, tokens.builder, { name: `${RUN} Sub-builder (renamed)`, city: 'Pune' });
  assert.equal(edit.status, 200, JSON.stringify(edit.payload));
  assert.equal(edit.payload.name, `${RUN} Sub-builder (renamed)`);
  assert.equal((await http('PATCH', `/builders/${id('sibling')}`, tokens.builder, { name: 'X' })).status, 403);
  assert.equal((await http('PATCH', `/builders/${id('subbuilder')}`, tokens.builder, { parentBuilderId: id('sibling') })).status, 403);
  assert.equal((await http('PATCH', `/builders/${id('sibling')}`, tokens.org, { city: 'Nashik' })).status, 200);
});

test('Society Head adds a resident directly (temporary password, must change it); not to another society', async () => {
  // Fresh temporary password, then the Head sets its own before working.
  const reset = await http('POST', `/societies/${id('soc-sub')}/head/reset-password`, tokens.org);
  const session = await login(`${RUN}-head-two@heads.test`, reset.payload.temporaryPassword, 'society_head');
  const token = session.payload.accessToken;
  assert.equal((await http('POST', '/auth/change-password', token, { currentPassword: reset.payload.temporaryPassword, newPassword: 'Head-Two-Own-Pass-1' })).status, 201);

  MailService.testOutbox.length = 0;
  const add = await http('POST', '/residential/residents', token, {
    fullName: 'Resident One', email: `${RUN}-resident@heads.test`, mobile: '9000000001', flatId: id('flat-sub'), temporaryPassword: 'Resident-Temp-1',
  });
  assert.equal(add.status, 201, JSON.stringify(add.payload));
  assert.ok(!JSON.stringify(add.payload).includes('Resident-Temp-1'));
  assert.match(MailService.testOutbox.at(-1).subject, /Your resident account/);
  const resident = await login(`${RUN}-resident@heads.test`, 'Resident-Temp-1', 'residential');
  assert.equal(resident.status, 201, JSON.stringify(resident.payload));
  assert.equal(resident.payload.mustChangePassword, true);

  const foreign = await http('POST', '/residential/residents', token, {
    fullName: 'Resident Two', email: `${RUN}-resident2@heads.test`, mobile: '9000000002', flatId: id('flat-sibling'), temporaryPassword: 'Resident-Temp-2',
  });
  assert.equal(foreign.status, 403);
  assert.equal((await http('POST', '/residential/residents', tokens.org, { fullName: 'X', email: 'x@heads.test', mobile: '9000000003', flatId: id('flat-sub'), temporaryPassword: 'Resident-Temp-3' })).status, 403);
});

test('Resident reports an issue with location and sensor snapshot; old clients and server-owned fields unchanged', async () => {
  const first = await login(`${RUN}-resident@heads.test`, 'Resident-Temp-1', 'residential');
  let token = first.payload.accessToken;
  assert.equal((await http('POST', '/auth/change-password', token, { currentPassword: 'Resident-Temp-1', newPassword: 'Resident-Own-1' })).status, 201);
  token = (await login(`${RUN}-resident@heads.test`, 'Resident-Own-1', 'residential')).payload.accessToken;

  const membership = await http('GET', '/residential/my-membership', token);
  assert.equal(membership.status, 200, JSON.stringify(membership.payload));
  assert.ok('societyContactNumber' in membership.payload);

  const notices = ds.getRepository('SocietyNotice');
  const author = await ds.getRepository('User').findOneByOrFail({ fullName: 'Admin org' });
  for (const status of ['Published', 'Draft']) {
    await notices.save({ societyId: id('soc-sub'), authorUserId: author.id, title: status,
      body: 'Service update', status, publishedAt: new Date(Date.now() - 60000) });
  }
  const own = await http('GET', '/notices?societyId=' + id('soc-sub'), token);
  assert.equal(own.status, 200);
  assert.deepEqual(own.payload.map(n => n.title), ['Published']);
  assert.equal((await http('GET', '/notices?societyId=' + id('soc-sibling'), token)).status, 403);
  assert.equal((await http('GET', '/complaints?societyId=' + id('soc-sibling'), token)).status, 403);
  assert.equal((await http('POST', '/devices', token, {})).status, 403);
  assert.equal((await http('PATCH', '/devices/' + id('pump'), token, { isEnabled: true })).status, 403);
  assert.equal((await http('PATCH', '/communication/simulation', token, { enabled: true })).status, 403);

  const snapshot = { towerTankPercent: 91, pressureBar: 2.4, pressureStatus: 'normal', isLive: true, source: 'demo' };
  const sent = await http('POST', '/complaints', token, {
    category: 'Low pressure', description: 'Low pressure in the kitchen tap', location: 'My flat', sensorSnapshot: snapshot,
    status: 'Resolved', assignedToUserId: 'someone-else', escalationLevel: 'SAARK',
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.payload));
  const complaints = ds.getRepository('Complaint');
  const { id: complaintId, ...copy } = await complaints.findOneByOrFail({ id: sent.payload.id });
  await complaints.save({ ...copy, residentId: author.id });
  await complaints.save({ ...copy, societyId: id('soc-sibling'), flatId: id('flat-sibling') });
  const history = await http('GET', '/complaints', token);
  assert.equal(history.status, 200);
  assert.deepEqual(history.payload.map(c => c.id), [complaintId]);
  assert.equal(history.payload[0].category, 'Low pressure');
  assert.equal(sent.payload.location, 'My flat');
  assert.deepEqual(JSON.parse(sent.payload.sensorSnapshot), snapshot);
  assert.equal(sent.payload.status, 'Submitted');
  assert.equal(sent.payload.assignedToUserId ?? null, null);
  assert.equal(sent.payload.escalationLevel, 'Society');

  const legacy = await http('POST', '/complaints', token, { category: 'Water Supply', description: 'No water', priority: 'Normal' });
  assert.equal(legacy.status, 201, JSON.stringify(legacy.payload));
  assert.equal(legacy.payload.location ?? null, null);
  assert.equal(legacy.payload.sensorSnapshot ?? null, null);

  assert.equal((await http('POST', '/complaints', token, { category: 'Leakage', description: 'x', location: 'Roof' })).status, 400);
  assert.equal((await http('POST', '/complaints', token, { category: 'Leakage', description: 'x', sensorSnapshot: [1, 2] })).status, 400);
});

test('No new Sub-organisation / Sub-builder admin accounts via POST /users', async () => {
  const sub = await http('POST', '/users', tokens.dist, {
    fullName: 'Sub Admin', email: `${RUN}-subadmin@heads.test`, username: `${RUN}-subadmin`, password: 'Sub-Admin-Password-1', role: 'organisation_admin', organisationId: id('suborg'),
  });
  assert.equal(sub.status, 400, JSON.stringify(sub.payload));
  assert.match(sub.payload.message, /no login/);
});
