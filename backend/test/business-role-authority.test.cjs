require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
// Organisation, Sub-organisation, Builder and Sub-builder administrators of a
// Distributor network get limited authority. Over real HTTP (real JWT, guards
// and scoping, temporary database copy), they must be refused every
// Distributor-only or Super-Admin-only endpoint, and they must never see
// businesses outside their own subtree.
require('./helpers/isolated-db.cjs').useIsolatedDatabase('business-role-authority');

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('../dist/app.module');

const RUN = `rbac-${Date.now()}`;
const PASSWORD = 'Rbac-Test-Password-2026';
const id = (name) => `${RUN}-${name}`;
let app;
let baseUrl;
let ds;
const sessions = {};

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

test.before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  ds = app.get(DataSource);

  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));
  await save('Distributor', { id: id('dist'), name: `${RUN} Distributor`, ownerName: 'RBAC Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Distributor', { id: id('dist2'), name: `${RUN} Other Distributor`, ownerName: 'RBAC Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Organisation', { id: id('org'), distributorId: id('dist'), name: `${RUN} Org`, isEnabled: true });
  await save('Organisation', { id: id('suborg'), distributorId: id('dist'), parentOrganisationId: id('org'), name: `${RUN} Sub-org`, isEnabled: true });
  await save('Organisation', { id: id('sibling'), distributorId: id('dist'), name: `${RUN} Sibling Org`, isEnabled: true });
  await save('Organisation', { id: id('foreign'), distributorId: id('dist2'), name: `${RUN} Foreign Org`, isEnabled: true });
  await save('Builder', { id: id('builder'), distributorId: id('dist'), organisationId: id('org'), name: `${RUN} Builder`, isEnabled: true });
  await save('Builder', { id: id('subbuilder'), distributorId: id('dist'), organisationId: id('org'), parentBuilderId: id('builder'), name: `${RUN} Sub-builder`, isEnabled: true });
  await save('Builder', { id: id('siblingbuilder'), distributorId: id('dist'), organisationId: id('sibling'), name: `${RUN} Sibling Builder`, isEnabled: true });
  await save('Society', { id: id('builder-society'), distributorId: id('dist'), builderId: id('builder'), name: `${RUN} Builder Society`, isEnabled: true });
  await save('Society', { id: id('suborg-society'), distributorId: id('dist'), organisationId: id('suborg'), name: `${RUN} Sub-org Society`, isEnabled: true });
  await save('Society', { id: id('sibling-society'), distributorId: id('dist'), organisationId: id('sibling'), name: `${RUN} Sibling Society`, isEnabled: true });
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const reporter = await save('User', { fullName: 'RBAC Reporter', email: `${RUN}-reporter@rbac.test`, username: `${RUN}-reporter@rbac.test`, passwordHash, isEnabled: true });
  for (const [key, society] of [['c-builder', 'builder-society'], ['c-suborg', 'suborg-society'], ['c-sibling', 'sibling-society']]) {
    await save('Complaint', { id: id(key), residentId: reporter.id, societyId: id(society), category: 'Equipment', description: `${RUN} issue`, status: 'Submitted', priority: 'Normal' });
  }

  const roles = {
    organisation: { role: 'organisation_admin', organisationId: id('org') },
    subOrganisation: { role: 'organisation_admin', organisationId: id('suborg') },
    builder: { role: 'builder_admin', organisationId: id('org'), builderId: id('builder') },
    subBuilder: { role: 'subbuilder_admin', organisationId: id('org'), builderId: id('subbuilder') },
  };
  for (const [key, scope] of Object.entries(roles)) {
    const email = `${RUN}-${key}@rbac.test`.toLowerCase();
    const user = await save('User', { fullName: `RBAC ${key}`, email, username: email, passwordHash, isEnabled: true, emailVerified: true });
    await save('UserRoleAssignment', { userId: user.id, distributorId: id('dist'), isEnabled: true, ...scope });
    // Network administrators sign in from the Distributor portal (protected flow).
    const login = await http('POST', '/auth/login', null, { usernameOrEmail: email, password: PASSWORD, portal: 'distributor' });
    assert.equal(login.status, 201, `${key} login: ${JSON.stringify(login.payload)}`);
    sessions[key] = { token: login.payload.accessToken, workspace: login.payload.user.workspace };
  }
});

test.after(async () => { if (app) await app.close(); });

const ROLES = ['organisation', 'subOrganisation', 'builder', 'subBuilder'];

test('Distributor-portal login issues the role\'s own portal, and the token works for API calls', async () => {
  const expected = { organisation: 'organisation', subOrganisation: 'organisation', builder: 'builder', subBuilder: 'builder' };
  for (const key of ROLES) {
    assert.equal(sessions[key].workspace.portal, expected[key], key);
    const me = await http('GET', '/auth/me', sessions[key].token);
    assert.equal(me.status, 200, `${key} /auth/me`);
  }
});

test('A–D are refused Distributor-only and Super-Admin-only endpoints', async () => {
  const forbidden = [
    ['GET', '/distributor/join-requests'],
    ['POST', '/distributor/join-requests/any-id/approve', {}],
    ['POST', '/distributor/join-requests/any-id/reject', {}],
    ['PATCH', `/distributors/${id('dist')}/branding`, { primaryColor: '#000000' }],
    ['PATCH', `/distributors/${id('dist')}`, { allowJoinRequests: false }],
    ['POST', '/devices', { name: 'x', deviceType: 'Pump' }],
    ['PATCH', '/devices/any-id', { name: 'x' }],
  ];
  for (const key of ROLES) {
    for (const [method, route, body] of forbidden) {
      const res = await http(method, route, sessions[key].token, body);
      assert.equal(res.status, 403, `${key} ${method} ${route} → ${res.status}`);
    }
  }
  // The Distributor's settings were not changed by any attempt.
  const dist = await ds.getRepository('Distributor').findOne({ where: { id: id('dist') } });
  assert.equal(dist.allowJoinRequests, true);
});

test('A–D cannot open businesses outside their own subtree', async () => {
  for (const key of ROLES) {
    for (const other of ['sibling', 'foreign']) {
      const res = await http('GET', `/organisations/${id(other)}`, sessions[key].token);
      assert.ok([403, 404].includes(res.status), `${key} GET organisation ${other} → ${res.status}`);
    }
    const res = await http('GET', `/builders/${id('siblingbuilder')}`, sessions[key].token);
    assert.ok([403, 404].includes(res.status), `${key} GET sibling builder → ${res.status}`);
  }
  for (const key of ['builder', 'subBuilder']) {
    const res = await http('GET', `/organisations/${id('org')}`, sessions[key].token);
    assert.ok([200, 403, 404].includes(res.status));
  }
  const sub = await http('GET', `/builders/${id('builder')}`, sessions.subBuilder.token);
  assert.ok([403, 404].includes(sub.status), `sub-builder GET parent builder → ${sub.status}`);
});

test('A–D directory lists contain only their own subtree', async () => {
  const visible = async (key, route) => {
    const res = await http('GET', route, sessions[key].token);
    if (res.status === 403) return [];
    assert.equal(res.status, 200, `${key} ${route} → ${res.status}`);
    return (Array.isArray(res.payload) ? res.payload : res.payload?.data || []).map((x) => x.id).filter((x) => String(x).startsWith(RUN));
  };
  assert.deepEqual((await visible('organisation', '/organisations')).sort(), [id('org'), id('suborg')].sort());
  assert.deepEqual(await visible('subOrganisation', '/organisations'), [id('suborg')]);
  for (const key of ROLES) {
    const builders = await visible(key, '/builders');
    assert.ok(!builders.includes(id('siblingbuilder')), `${key} sees a sibling builder`);
    const orgs = await visible(key, '/organisations');
    assert.ok(!orgs.includes(id('sibling')) && !orgs.includes(id('foreign')), `${key} sees another organisation`);
  }
  assert.deepEqual((await visible('builder', '/builders')).sort(), [id('builder'), id('subbuilder')].sort());
  assert.deepEqual(await visible('subBuilder', '/builders'), [id('subbuilder')]);
});

test('Equipment issues (/complaints) are scoped to each administrator\'s own subtree', async () => {
  const seen = async (key) => {
    const res = await http('GET', '/complaints', sessions[key].token);
    assert.equal(res.status, 200, `${key} /complaints → ${res.status}`);
    return res.payload.map((c) => c.id).filter((x) => String(x).startsWith(RUN)).sort();
  };
  // An Organisation sees everything below it, including its Builders' societies.
  assert.deepEqual(await seen('organisation'), [id('c-builder'), id('c-suborg')].sort());
  assert.deepEqual(await seen('subOrganisation'), [id('c-suborg')]);
  assert.deepEqual(await seen('builder'), [id('c-builder')]);
  assert.deepEqual(await seen('subBuilder'), []);
});

test('Organisation/Builder portals are for independent businesses only; network members are sent to Distributor', async () => {
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  // Independent businesses (no distributor anywhere up the chain).
  await save('Organisation', { id: id('ind-org'), distributorId: null, name: `${RUN} Independent Org`, isEnabled: true });
  await save('Builder', { id: id('ind-builder'), distributorId: null, organisationId: null, name: `${RUN} Independent Builder`, isEnabled: true });
  // Network membership only through the parent: no distributorId on the sub-org or on the assignment.
  await save('Organisation', { id: id('via-parent'), distributorId: null, parentOrganisationId: id('org'), name: `${RUN} Via-parent Sub-org`, isEnabled: true });
  await save('Builder', { id: id('via-org-builder'), distributorId: null, organisationId: id('org'), name: `${RUN} Via-org Builder`, isEnabled: true });
  const people = {
    indOrg: { role: 'organisation_admin', organisationId: id('ind-org') },
    indBuilder: { role: 'builder_admin', builderId: id('ind-builder') },
    viaParent: { role: 'organisation_admin', organisationId: id('via-parent') },
    viaOrgBuilder: { role: 'builder_admin', builderId: id('via-org-builder') },
  };
  const email = (k) => `${RUN}-portal-${k}@rbac.test`.toLowerCase();
  for (const [key, scope] of Object.entries(people)) {
    const user = await save('User', { fullName: `Portal ${key}`, email: email(key), username: email(key), passwordHash, isEnabled: true, emailVerified: true });
    await save('UserRoleAssignment', { userId: user.id, distributorId: null, isEnabled: true, ...scope });
  }
  const login = (key, portal) => http('POST', '/auth/login', null, { usernameOrEmail: email(key), password: PASSWORD, portal });
  const NETWORK_MSG = new RegExp(`part of ${RUN} Distributor's network\\. Sign in from Distributor on the business category page`);

  // Network members (direct assignment distributorId, via parent org, via owning org) are refused on independent portals.
  for (const [key, portal] of [['organisation', 'organisation'], ['subOrganisation', 'organisation'], ['viaParent', 'organisation'], ['builder', 'builder'], ['subBuilder', 'builder'], ['viaOrgBuilder', 'builder']]) {
    const user = key in people ? email(key) : `${RUN}-${key}@rbac.test`.toLowerCase();
    const res = await http('POST', '/auth/login', null, { usernameOrEmail: user, password: PASSWORD, portal });
    assert.equal(res.status, 403, `${key} on ${portal}: ${JSON.stringify(res.payload)}`);
    assert.match(res.payload.message, NETWORK_MSG, key);
  }
  // ...and accepted on the Distributor portal, including membership resolved through a parent.
  for (const [key, expected] of [['viaParent', 'organisation'], ['viaOrgBuilder', 'builder']]) {
    const res = await login(key, 'distributor');
    assert.equal(res.status, 201, `${key} on distributor: ${JSON.stringify(res.payload)}`);
    assert.equal(res.payload.user.workspace.portal, expected);
  }
  // Independent businesses use their own portal and are refused on Distributor.
  for (const [key, portal] of [['indOrg', 'organisation'], ['indBuilder', 'builder']]) {
    const ok = await login(key, portal);
    assert.equal(ok.status, 201, `${key} on ${portal}: ${JSON.stringify(ok.payload)}`);
    assert.equal(ok.payload.user.workspace.portal, portal);
    const refused = await login(key, 'distributor');
    assert.equal(refused.status, 403);
    assert.match(refused.payload.message, /works directly with SAARK/);
    // Independent businesses keep SAARK branding.
    const brand = await http('GET', '/distributors/workspace/branding', ok.payload.accessToken);
    assert.equal(brand.status, 200, `${key} branding: ${JSON.stringify(brand.payload)}`);
    assert.equal(brand.payload.distributorId, null);
    assert.equal(brand.payload.bmsDisplayName, 'SAARK BMS');
  }
  // A builder linked to the network only through its organisation gets that distributor's branding.
  const via = await login('viaOrgBuilder', 'distributor');
  const viaBrand = await http('GET', '/distributors/workspace/branding', via.payload.accessToken);
  assert.equal(viaBrand.status, 200);
  assert.equal(viaBrand.payload.distributorId, id('dist'));
});

test('A–D workspaces resolve their Distributor\'s branding (white-label), never SAARK', async () => {
  for (const key of ROLES) {
    const res = await http('GET', '/distributors/workspace/branding', sessions[key].token);
    assert.equal(res.status, 200, `${key}: ${JSON.stringify(res.payload)}`);
    assert.equal(res.payload.distributorId, id('dist'), key);
    assert.equal(res.payload.companyName, `${RUN} Distributor`, key);
  }
});
