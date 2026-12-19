require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
// Disable / enable and remove (soft delete) Organisations, Sub-organisations,
// Builders and Sub-builders. Real HTTP, real JWT and guards, isolated database.
require('./helpers/isolated-db.cjs').useIsolatedDatabase('business-removal');

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('../dist/app.module');

const RUN = `brm-${Date.now()}`;
const PASSWORD = 'Business-Removal-Pass-2026';
const id = (name) => `${RUN}-${name}`;
const name = (key) => `${RUN} ${key}`;
let app;
let baseUrl;
let ds;
const tokens = {};
const emails = {};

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
const login = (email, portal = 'distributor') => http('POST', '/auth/login', null, { usernameOrEmail: email, password: PASSWORD, portal });

test.before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  ds = app.get(DataSource);
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));

  // Network A: Org → (Sub-org empty, Sub-org with a society); Org → Builder → (Sub-builder empty, Sub-builder with a society); Org → Sibling builder.
  // Network B: another distributor with its own organisation.
  await save('Distributor', { id: id('dist'), name: name('Network'), ownerName: 'Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Distributor', { id: id('dist-b'), name: name('Other Network'), ownerName: 'Owner', isEnabled: true, organisationsLimit: 25 });
  const org = (key, extra) => save('Organisation', { id: id(key), distributorId: id('dist'), name: name(key), isEnabled: true, ...extra });
  const builder = (key, extra) => save('Builder', { id: id(key), distributorId: id('dist'), organisationId: id('org'), name: name(key), isEnabled: true, ...extra });
  await org('org');
  await org('suborg-empty', { parentOrganisationId: id('org') });
  await org('suborg-full', { parentOrganisationId: id('org') });
  await save('Organisation', { id: id('org-b'), distributorId: id('dist-b'), name: name('org-b'), isEnabled: true });
  await builder('builder');
  await builder('sub-empty', { parentBuilderId: id('builder') });
  await builder('sub-full', { parentBuilderId: id('builder') });
  await builder('sibling');

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const user = async (key) => {
    const email = `${RUN}-${key}@removal.test`.toLowerCase();
    emails[key] = email;
    return save('User', { fullName: `User ${key}`, email, username: email, passwordHash, isEnabled: true, emailVerified: true });
  };
  for (const [key, parent] of Object.entries({ 'suborg-full': { organisationId: id('suborg-full') }, 'sub-full': { builderId: id('sub-full') } })) {
    await save('Society', { id: id(`soc-${key}`), name: name(`soc ${key}`), societyCode: `R${key.length}${Date.now() % 100000}`, distributorId: id('dist'), isEnabled: true, ...parent });
    await save('Tower', { id: id(`tower-${key}`), societyId: id(`soc-${key}`), name: 'Wing A', isEnabled: true });
    await save('Flat', { id: id(`flat-${key}`), towerId: id(`tower-${key}`), floorNumber: 1, flatNumber: '101', isEnabled: true });
    const resident = await user(`resident-${key}`);
    await save('ResidentMembership', {
      userId: resident.id, societyId: id(`soc-${key}`), towerId: id(`tower-${key}`), flatId: id(`flat-${key}`),
      floorNumber: 1, flatNumber: '101', residentType: 'Owner', emailVerified: true, status: 'Approved',
    });
  }

  const sessions = {
    dist: { role: 'distributor_admin', distributorId: id('dist') },
    distB: { role: 'distributor_admin', distributorId: id('dist-b') },
    org: { role: 'organisation_admin', distributorId: id('dist'), organisationId: id('org') },
    builder: { role: 'builder_admin', distributorId: id('dist'), organisationId: id('org'), builderId: id('builder') },
    sibling: { role: 'builder_admin', distributorId: id('dist'), organisationId: id('org'), builderId: id('sibling') },
  };
  for (const [key, scope] of Object.entries(sessions)) {
    const u = await user(key);
    await save('UserRoleAssignment', { userId: u.id, isEnabled: true, ...scope });
    const res = await login(emails[key]);
    assert.equal(res.status, 201, `${key} login: ${JSON.stringify(res.payload)}`);
    tokens[key] = res.payload.accessToken;
  }
  // An existing (legacy) admin assignment and a pending invitation on the empty sub-organisation.
  const legacy = await user('suborg-admin');
  await save('UserRoleAssignment', { id: id('suborg-assignment'), userId: legacy.id, isEnabled: true, role: 'organisation_admin', distributorId: id('dist'), organisationId: id('suborg-empty') });
  await save('Invitation', {
    id: id('suborg-invite'), email: `${RUN}-invitee@removal.test`, role: 'organisation_admin', distributorId: id('dist'),
    organisationId: id('suborg-empty'), companyName: name('suborg-empty'), tokenHash: `${RUN}-hash`, expiresAt: new Date(Date.now() + 86400000), status: 'Pending',
  });
});

test.after(async () => { if (app) await app.close(); });

test('Organisation admin: removal blocked while a society remains, then removes an empty sub-organisation (typed name, soft delete, side effects)', async () => {
  const check = await http('GET', `/organisations/${id('suborg-full')}/removal-check`, tokens.org);
  assert.equal(check.status, 200, JSON.stringify(check.payload));
  assert.equal(check.payload.canRemove, false);
  assert.equal(check.payload.summary, '1 society with 1 resident');
  const blocked = await http('DELETE', `/organisations/${id('suborg-full')}`, tokens.org, { confirmName: name('suborg-full') });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.payload.code, 'HAS_CHILDREN');
  assert.match(blocked.payload.message, /1 society with 1 resident/);

  const empty = await http('GET', `/organisations/${id('suborg-empty')}/removal-check`, tokens.org);
  assert.equal(empty.payload.canRemove, true);
  assert.equal((await http('DELETE', `/organisations/${id('suborg-empty')}`, tokens.org, { confirmName: 'wrong name' })).status, 400);
  const removed = await http('DELETE', `/organisations/${id('suborg-empty')}`, tokens.org, { confirmName: name('suborg-empty') });
  assert.equal(removed.status, 200, JSON.stringify(removed.payload));
  assert.equal(removed.payload.removed, true);
  assert.equal(removed.payload.disabledAssignments, 1);
  assert.equal(removed.payload.revokedInvitations, 1);

  const row = await ds.getRepository('Organisation').findOne({ where: { id: id('suborg-empty') } });
  assert.ok(row, 'never hard-deleted');
  assert.ok(row.deletedAt);
  assert.equal((await ds.getRepository('UserRoleAssignment').findOne({ where: { id: id('suborg-assignment') } })).isEnabled, false);
  assert.equal((await ds.getRepository('Invitation').findOne({ where: { id: id('suborg-invite') } })).status, 'Revoked');
  const audit = await ds.query("SELECT action_type FROM audit_logs WHERE entity_id = ? AND action_type = 'REMOVE_BUSINESS'", [id('suborg-empty')]);
  assert.equal(audit.length, 1);

  const list = await http('GET', '/organisations', tokens.org);
  assert.ok(!list.payload.some((o) => o.id === id('suborg-empty')), 'removed businesses are hidden from lists');
  assert.equal((await http('DELETE', `/organisations/${id('suborg-empty')}`, tokens.org)).status, 404);
  const tree = await http('GET', '/hierarchy/network', tokens.dist);
  assert.ok(!JSON.stringify(tree.payload).includes(id('suborg-empty')), 'removed businesses are hidden from the hierarchy');
});

test('Never your own business and never outside your branch (403)', async () => {
  assert.equal((await http('DELETE', `/organisations/${id('org')}`, tokens.org)).status, 403);
  assert.equal((await http('PATCH', `/organisations/${id('org')}/status`, tokens.org, { isEnabled: false })).status, 403);
  assert.equal((await http('DELETE', `/builders/${id('builder')}`, tokens.builder)).status, 403);
  assert.equal((await http('DELETE', `/builders/${id('sibling')}`, tokens.builder)).status, 403);
  assert.equal((await http('DELETE', `/builders/${id('sub-empty')}`, tokens.sibling)).status, 403);
  assert.equal((await http('DELETE', `/organisations/${id('suborg-full')}`, tokens.builder)).status, 403);
  assert.equal((await http('DELETE', `/organisations/${id('org-b')}`, tokens.dist)).status, 403);
  assert.equal((await http('PATCH', `/builders/${id('builder')}/status`, tokens.distB, { isEnabled: false })).status, 403);
  assert.equal((await http('GET', `/builders/${id('builder')}/removal-check`, tokens.distB)).status, 403);
  assert.equal((await http('PATCH', `/builders/${id('sibling')}/status`, tokens.dist, { isEnabled: 'no' })).status, 400);
});

test('Builder admin removes an empty sub-builder (freeing the slot); blocked while a sub-builder has a society', async () => {
  const blocked = await http('DELETE', `/builders/${id('sub-full')}`, tokens.builder);
  assert.equal(blocked.status, 409);
  assert.match(blocked.payload.message, /1 society with 1 resident/);

  // Fill the builder to its limit of 5 direct sub-builders (2 exist).
  for (const n of [1, 2, 3]) {
    const res = await http('POST', '/builders', tokens.builder, { name: name(`extra ${n}`), isSubBuilder: true, parentBuilderId: id('builder') });
    assert.equal(res.status, 201, JSON.stringify(res.payload));
  }
  assert.equal((await http('POST', '/builders', tokens.builder, { name: name('extra 4'), isSubBuilder: true, parentBuilderId: id('builder') })).status, 400);
  const removed = await http('DELETE', `/builders/${id('sub-empty')}`, tokens.builder, { confirmName: name('sub-empty') });
  assert.equal(removed.status, 200, JSON.stringify(removed.payload));
  const again = await http('POST', '/builders', tokens.builder, { name: name('extra 4'), isSubBuilder: true, parentBuilderId: id('builder') });
  assert.equal(again.status, 201, 'the removed sub-builder frees its capacity slot');
  const list = await http('GET', '/builders', tokens.builder);
  assert.ok(!list.payload.some((b) => b.id === id('sub-empty')));
});

test('Distributor and Organisation admin: a lead builder with sub-builders cannot be removed; Distributor removes an organisation-level business in its network', async () => {
  const check = await http('GET', `/builders/${id('builder')}/removal-check`, tokens.dist);
  assert.equal(check.status, 200);
  assert.equal(check.payload.canRemove, false);
  assert.match(check.payload.summary, /sub-builders/);
  assert.equal((await http('DELETE', `/builders/${id('builder')}`, tokens.org)).status, 409);
  const orgCheck = await http('GET', `/organisations/${id('org')}/removal-check`, tokens.dist);
  assert.match(orgCheck.payload.summary, /1 sub-organisation, 2 builders/);
  // An empty sibling builder can be removed by the Distributor.
  const removed = await http('DELETE', `/builders/${id('sibling')}`, tokens.dist, { confirmName: name('sibling') });
  assert.equal(removed.status, 200, JSON.stringify(removed.payload));
  assert.equal(removed.payload.disabledAssignments, 1);
  // Its administrator's session ends and the next sign-in is refused.
  const me = await http('GET', '/builders', tokens.sibling);
  assert.equal(me.status, 401);
  const relogin = await login(emails.sibling);
  assert.notEqual(relogin.status, 201);
});

test('Disable / enable: the business stays, its administrator cannot sign in while disabled, and the badge data is exposed', async () => {
  const disabled = await http('PATCH', `/builders/${id('builder')}/status`, tokens.org, { isEnabled: false });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.payload));
  assert.equal(disabled.payload.isEnabled, false);
  const listed = await http('GET', '/builders', tokens.org);
  assert.equal(listed.payload.find((b) => b.id === id('builder')).isEnabled, false, 'still listed, flagged disabled');

  const session = await http('GET', '/builders', tokens.builder);
  assert.equal(session.status, 401);
  assert.match(session.payload.message, /is disabled/);
  const signIn = await login(emails.builder);
  assert.equal(signIn.status, 403);
  assert.equal(signIn.payload.code, 'BUSINESS_DISABLED');
  assert.match(signIn.payload.message, new RegExp(`${name('builder')} is disabled`));
  const audit = await ds.query("SELECT action_type FROM audit_logs WHERE entity_id = ? AND action_type = 'DISABLE_BUSINESS'", [id('builder')]);
  assert.equal(audit.length, 1);

  // Disabling an Organisation also pauses the Builder admins under it.
  assert.equal((await http('PATCH', `/builders/${id('builder')}/status`, tokens.org, { isEnabled: true })).status, 200);
  assert.equal((await login(emails.builder)).status, 201);
  assert.equal((await http('PATCH', `/organisations/${id('org')}/status`, tokens.dist, { isEnabled: false })).status, 200);
  assert.equal((await login(emails.org)).status, 403);
  assert.equal((await login(emails.builder)).status, 403);
  assert.equal((await http('PATCH', `/organisations/${id('org')}/status`, tokens.dist, { isEnabled: true })).status, 200);
  assert.equal((await login(emails.org)).status, 201);
  assert.equal((await login(emails.builder)).status, 201);
});
