require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
// Distributor = whole network down to towers, flats and residents; an
// Organisation sees only its own branch (incl. its Builders' societies); a
// different Distributor sees nothing. Also: own-scope creation from the JWT,
// the aggregate network tree, and Society Head network branding.
// Real HTTP, real JWT and guards, temporary database copy.
require('./helpers/isolated-db.cjs').useIsolatedDatabase('network-scope');

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('../dist/app.module');
const { MailService } = require('../dist/mail/mail.service');

const RUN = `net-${Date.now()}`;
const PASSWORD = 'Network-Scope-Password-2026';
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
const ids = (list) => new Set((list || []).map((x) => x.id));

test.before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  ds = app.get(DataSource);
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));

  // "Bajaj" network: Dupal (org) → builder → sub-builder; a sibling org; and an
  // independent organisation. "Other" is a different Distributor.
  await save('Distributor', { id: id('bajaj'), name: `${RUN} Bajaj Industries`, ownerName: 'Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Distributor', { id: id('other'), name: `${RUN} Other Distributor`, ownerName: 'Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Organisation', { id: id('dupal'), distributorId: id('bajaj'), name: `${RUN} Dupal`, isEnabled: true });
  await save('Organisation', { id: id('sibling'), distributorId: id('bajaj'), name: `${RUN} Sibling`, isEnabled: true });
  await save('Organisation', { id: id('foreign'), distributorId: id('other'), name: `${RUN} Foreign`, isEnabled: true });
  await save('Organisation', { id: id('indep'), distributorId: null, name: `${RUN} Independent`, isEnabled: true });
  await save('Builder', { id: id('builder'), distributorId: id('bajaj'), organisationId: id('dupal'), name: `${RUN} Builder`, isEnabled: true });
  await save('Builder', { id: id('subbuilder'), distributorId: id('bajaj'), organisationId: id('dupal'), parentBuilderId: id('builder'), name: `${RUN} Sub-builder`, isEnabled: true });
  await save('Builder', { id: id('siblingbuilder'), distributorId: id('bajaj'), organisationId: id('sibling'), name: `${RUN} Sibling Builder`, isEnabled: true });
  const societies = {
    dupal: { organisationId: id('dupal'), distributorId: id('bajaj') },
    builder: { builderId: id('builder'), distributorId: id('bajaj') },
    sibling: { organisationId: id('sibling'), distributorId: id('bajaj') },
    foreign: { organisationId: id('foreign'), distributorId: id('other') },
    indep: { organisationId: id('indep'), distributorId: null },
  };
  for (const [key, parent] of Object.entries(societies)) {
    await save('Society', { id: id(`soc-${key}`), name: `${RUN} ${key} Society`, isEnabled: true, ...parent });
    await save('Tower', { id: id(`tower-${key}`), societyId: id(`soc-${key}`), name: `${key} Tower`, isEnabled: true });
    await save('Flat', { id: id(`flat-${key}`), towerId: id(`tower-${key}`), floorNumber: 1, flatNumber: '101', isEnabled: true });
  }
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const user = async (key) => {
    const email = `${RUN}-${key}@network.test`.toLowerCase();
    return save('User', { fullName: `Net ${key}`, email, username: email, passwordHash, isEnabled: true, emailVerified: true });
  };
  // An approved resident in Dupal's society and an open issue in the builder's society.
  const resident = await user('resident');
  await save('ResidentMembership', { userId: resident.id, societyId: id('soc-dupal'), towerId: id('tower-dupal'), flatId: id('flat-dupal'), floorNumber: 1, flatNumber: '101', emailVerified: true, status: 'Approved' });
  await save('UserRoleAssignment', { userId: resident.id, role: 'viewer', societyId: id('soc-dupal'), towerId: id('tower-dupal'), flatId: id('flat-dupal'), isEnabled: true });
  await save('Complaint', { id: id('issue'), residentId: resident.id, societyId: id('soc-builder'), category: 'Equipment', description: 'issue', status: 'Submitted', priority: 'Normal' });

  const sessions = {
    bajaj: [{ role: 'distributor_admin', distributorId: id('bajaj') }, 'distributor'],
    other: [{ role: 'distributor_admin', distributorId: id('other') }, 'distributor'],
    dupal: [{ role: 'organisation_admin', organisationId: id('dupal') }, 'distributor'],
    builder: [{ role: 'builder_admin', organisationId: id('dupal'), builderId: id('builder') }, 'distributor'],
    subbuilder: [{ role: 'subbuilder_admin', organisationId: id('dupal'), builderId: id('subbuilder') }, 'distributor'],
    builderHead: [{ role: 'society_admin', societyId: id('soc-builder'), builderId: id('builder'), distributorId: id('bajaj') }, 'society_head'],
  };
  for (const [key, [scope, portal]] of Object.entries(sessions)) {
    const u = await user(key);
    await save('UserRoleAssignment', { userId: u.id, isEnabled: true, ...scope });
    const login = await http('POST', '/auth/login', null, { usernameOrEmail: u.email, password: PASSWORD, portal });
    assert.equal(login.status, 201, `${key} login: ${JSON.stringify(login.payload)}`);
    tokens[key] = login.payload.accessToken;
  }
});

test.after(async () => { if (app) await app.close(); });

test('Bajaj (Distributor) sees Dupal\'s towers, flats and residents, and its builders\' societies', async () => {
  const societies = ids((await http('GET', '/societies', tokens.bajaj)).payload);
  for (const key of ['dupal', 'builder', 'sibling']) assert.ok(societies.has(id(`soc-${key}`)), `society ${key}`);
  assert.ok(!societies.has(id('soc-foreign')) && !societies.has(id('soc-indep')));

  const towers = ids((await http('GET', '/towers', tokens.bajaj)).payload);
  assert.ok(towers.has(id('tower-dupal')) && towers.has(id('tower-builder')));
  assert.ok(!towers.has(id('tower-foreign')));

  const flats = await http('GET', `/flats?towerId=${id('tower-dupal')}`, tokens.bajaj);
  assert.equal(flats.status, 200, JSON.stringify(flats.payload));

  const residents = await http('GET', `/users/resident-count?societyId=${id('soc-dupal')}`, tokens.bajaj);
  assert.equal(residents.status, 200);
  assert.equal(residents.payload.residents, 1);

  const users = ids((await http('GET', '/users', tokens.bajaj)).payload);
  assert.ok(users.size > 0);

  const issues = ids((await http('GET', '/complaints', tokens.bajaj)).payload);
  assert.ok(issues.has(id('issue')), 'open issue in a builder society');
});

test('Dupal (Organisation) sees its own branch incl. its Builders\' societies, never the sibling organisation', async () => {
  const societies = ids((await http('GET', '/societies', tokens.dupal)).payload);
  assert.ok(societies.has(id('soc-dupal')) && societies.has(id('soc-builder')));
  assert.ok(!societies.has(id('soc-sibling')) && !societies.has(id('soc-foreign')));
  const towers = ids((await http('GET', '/towers', tokens.dupal)).payload);
  assert.ok(towers.has(id('tower-builder')));
  assert.ok(!towers.has(id('tower-sibling')));
  assert.ok(ids((await http('GET', '/complaints', tokens.dupal)).payload).has(id('issue')));
  const sibling = await http('GET', `/societies/${id('soc-sibling')}`, tokens.dupal);
  assert.ok([403, 404].includes(sibling.status));
});

test('A different Distributor sees none of Bajaj\'s data', async () => {
  const societies = ids((await http('GET', '/societies', tokens.other)).payload);
  assert.ok(societies.has(id('soc-foreign')));
  for (const key of ['dupal', 'builder', 'sibling']) assert.ok(!societies.has(id(`soc-${key}`)));
  assert.ok(!ids((await http('GET', '/towers', tokens.other)).payload).has(id('tower-dupal')));
  assert.ok(!ids((await http('GET', '/complaints', tokens.other)).payload).has(id('issue')));
  const res = await http('GET', `/users/resident-count?societyId=${id('soc-dupal')}`, tokens.other);
  assert.equal(res.status, 403);
});

test('Network tree: rooted at the signed-in business, with counts per node', async () => {
  const bajaj = (await http('GET', '/hierarchy/network', tokens.bajaj)).payload;
  assert.equal(bajaj.type, 'distributor');
  const dupal = bajaj.children.find((n) => n.id === id('dupal'));
  assert.ok(dupal, 'Dupal under Bajaj');
  assert.ok(bajaj.children.some((n) => n.id === id('sibling')));
  assert.ok(!JSON.stringify(bajaj).includes(id('foreign')));
  assert.equal(dupal.counts.societies, 2); // own + builder's
  assert.equal(dupal.counts.subBusinesses, 2); // builder + sub-builder
  assert.equal(dupal.counts.residents, 1);
  assert.equal(dupal.counts.openIssues, 1);
  assert.equal(dupal.counts.flats, 2);

  const own = (await http('GET', '/hierarchy/network', tokens.dupal)).payload;
  assert.equal(own.id, id('dupal'));
  assert.ok(!JSON.stringify(own).includes(id('sibling')));

  const builder = (await http('GET', '/hierarchy/network', tokens.builder)).payload;
  assert.equal(builder.id, id('builder'));
  assert.ok(builder.children.some((n) => n.id === id('subbuilder')));

  const sub = (await http('GET', '/hierarchy/network', tokens.subbuilder)).payload;
  assert.equal(sub.id, id('subbuilder'));
  assert.equal(sub.counts.subBusinesses, 0);
});

test('Own-scope creation: parent and network come from the JWT; other parents are refused; limit of 5', async () => {
  const created = await http('POST', '/organisations', tokens.dupal, { name: `${RUN} New Sub-org` });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  assert.equal(created.payload.parentOrganisationId, id('dupal'));
  assert.equal(created.payload.distributorId, id('bajaj'));

  const wrongParent = await http('POST', '/organisations', tokens.dupal, { name: `${RUN} X`, isSubOrganisation: true, parentOrganisationId: id('sibling') });
  assert.equal(wrongParent.status, 403);
  const wrongNetwork = await http('POST', '/organisations', tokens.dupal, { name: `${RUN} Y`, distributorId: id('other') });
  assert.equal(wrongNetwork.status, 403);
  for (let i = 2; i <= 5; i += 1) {
    assert.equal((await http('POST', '/organisations', tokens.dupal, { name: `${RUN} Sub ${i}` })).status, 201);
  }
  const sixth = await http('POST', '/organisations', tokens.dupal, { name: `${RUN} Sub 6` });
  assert.equal(sixth.status, 400);

  const builder = await http('POST', '/builders', tokens.dupal, { name: `${RUN} New Builder` });
  assert.equal(builder.status, 201);
  assert.equal(builder.payload.organisationId, id('dupal'));
  assert.equal((await http('POST', '/builders', tokens.dupal, { name: `${RUN} Z`, organisationId: id('sibling') })).status, 403);

  const subBuilder = await http('POST', '/builders', tokens.builder, { name: `${RUN} New Sub-builder` });
  assert.equal(subBuilder.status, 201, JSON.stringify(subBuilder.payload));
  assert.equal(subBuilder.payload.parentBuilderId, id('builder'));
  assert.equal((await http('POST', '/builders', tokens.builder, { name: `${RUN} W`, isSubBuilder: true, parentBuilderId: id('siblingbuilder') })).status, 403);
  assert.equal((await http('POST', '/builders', tokens.subbuilder, { name: `${RUN} V` })).status, 403);
});

test('Add and invite: Distributor adds an Organisation and a Builder and invites their administrators; sub-business invites 400; Org/Builder workspaces cannot invite', async () => {
  // Distributor: a business is added only through Invite Administrator
  // (business + administrator together, owner rule 2026-12-19). The old direct
  // create calls the full-page forms used are refused.
  const directOrg = await http('POST', '/organisations', tokens.bajaj, {
    distributorId: id('bajaj'), isSubOrganisation: false, name: `${RUN} Direct Org`, address: '', pincode: '', contact: '',
    deviceLimit: 100, logoUrl: '', themeUrl: '', isEnabled: true, isPaid: false,
  });
  assert.equal(directOrg.status, 403, JSON.stringify(directOrg.payload));
  assert.match(directOrg.payload.message, /Invite Administrator/);
  const directBuilder = await http('POST', '/builders', tokens.bajaj, {
    name: `${RUN} Direct Builder`, code: '', city: '', state: '', contact: '', isSubBuilder: false,
  });
  assert.equal(directBuilder.status, 403, JSON.stringify(directBuilder.payload));

  const addWithAdmin = async (businessType, key) => {
    const res = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, {
      businessType,
      business: { name: `${RUN} Invited ${key}`, email: `${RUN}-biz-${key}@network.test`.toLowerCase(), phone: '9000000000', city: 'Pune', state: 'Maharashtra' },
      admin: { fullName: `Admin ${key}`, email: `${RUN}-first-${key}@network.test`.toLowerCase(), mobile: '9000000000' },
    });
    assert.equal(res.status, 201, JSON.stringify(res.payload));
    return { status: res.status, payload: res.payload.business };
  };
  const org = await addWithAdmin('ORGANISATION', 'org');
  assert.equal(org.payload.distributorId, id('bajaj'));
  assert.equal(org.payload.parentOrganisationId, null);
  const builder = await addWithAdmin('BUILDER', 'builder');
  assert.equal(builder.payload.distributorId, id('bajaj'));
  assert.equal(builder.payload.parentBuilderId, null);

  // Both appear in the Distributor's lists used by the invite dialog, already invited.
  const orgRow = ((await http('GET', '/organisations', tokens.bajaj)).payload || []).find((o) => o.id === org.payload.id);
  assert.equal(orgRow?.adminStatus, 'invited');
  assert.ok(ids((await http('GET', '/builders', tokens.bajaj)).payload).has(builder.payload.id));

  const subOrg = await ds.getRepository('Organisation').findOne({ where: { parentOrganisationId: id('dupal') } });
  assert.ok(subOrg, 'a sub-organisation of Dupal exists (created above)');

  MailService.testOutbox.length = 0;
  const invite = (token, businessType, businessId, key) => http('POST', '/admin/invitations/invite-admin-to-existing-business', token, {
    businessType, businessId, fullName: `Invitee ${key}`, email: `${RUN}-invitee-${key}@network.test`, mobile: '9000000000',
  });
  // Only the Distributor invites, and only lead businesses have a login.
  const sent = [];
  for (const [type, businessId, key, role] of [
    ['ORGANISATION', org.payload.id, 'org', 'organisation_admin'],
    ['BUILDER', builder.payload.id, 'builder', 'builder_admin'],
  ]) {
    const res = await invite(tokens.bajaj, type, businessId, key);
    assert.equal(res.status, 201, `${key}: ${JSON.stringify(res.payload)}`);
    assert.equal(res.payload.invitation.role, role, key);
    assert.equal(res.payload.invitationEmailStatus, 'sent', key);
    sent.push(`${RUN}-invitee-${key}@network.test`.toLowerCase());
  }
  assert.deepEqual(MailService.testOutbox.map((m) => m.to[0]).sort(), sent.sort());

  // Sub-organisation / Sub-builder: 400 with a clear message, even for the Distributor.
  for (const [type, businessId] of [['ORGANISATION', subOrg.id], ['BUILDER', id('subbuilder')]]) {
    const res = await invite(tokens.bajaj, type, businessId, `sub-${type}`);
    assert.equal(res.status, 400, JSON.stringify(res.payload));
    assert.match(res.payload.message, /no login/);
  }
  for (const businessType of ['SUB_ORGANISATION', 'SUB_BUILDER']) {
    const res = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, {
      businessType,
      business: { name: `${RUN} ${businessType}`, email: `${RUN}-${businessType}@network.test`.toLowerCase(), phone: '9000000000', city: 'Pune', state: 'MH' },
      admin: { fullName: 'Sub Admin', email: `${RUN}-${businessType}-admin@network.test`.toLowerCase(), mobile: '9000000000' },
    });
    assert.equal(res.status, 400, JSON.stringify(res.payload));
    assert.match(res.payload.message, /no login/);
  }
  // Organisation / Builder workspaces cannot use any administrator invite endpoint.
  for (const token of [tokens.dupal, tokens.builder]) {
    assert.equal((await invite(token, 'BUILDER', id('subbuilder'), 'x1')).status, 403);
    assert.equal((await http('POST', '/admin/invitations/create-business-with-admin', token, {})).status, 403);
    assert.equal((await http('POST', `/builders/${id('subbuilder')}/invite-administrator`, token, { fullName: 'X', email: 'x@network.test' })).status, 403);
    assert.equal((await http('POST', `/organisations/${subOrg.id}/invite-administrator`, token, { fullName: 'X', email: 'x@network.test' })).status, 403);
  }
  // Out of scope for the Distributor.
  assert.equal((await invite(tokens.other, 'ORGANISATION', org.payload.id, 'x4')).status, 403);
  assert.equal(MailService.testOutbox.length, sent.length);
});

test('Invite Administrator → activation: the business turns Active with its administrator, the invitation is Accepted, no manual step', async () => {
  MailService.testOutbox.length = 0;
  const email = `${RUN}-activate@network.test`.toLowerCase();
  const created = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, {
    businessType: 'ORGANISATION',
    business: { name: `${RUN} Activation Org`, email: `${RUN}-actbiz@network.test`.toLowerCase(), phone: '9000000000', city: 'Pune', state: 'Maharashtra' },
    admin: { fullName: 'Asha Activation', email, mobile: '9000000000' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  const orgId = created.payload.business.id;
  const row = async () => ((await http('GET', '/organisations', tokens.bajaj)).payload || []).find((o) => o.id === orgId);
  assert.equal((await row()).adminStatus, 'invited');

  // The invitee opens the emailed link and sets a password.
  const mail = MailService.testOutbox.find((m) => m.to.includes(email));
  const token = /token=([a-f0-9]{64})/.exec(`${mail?.html ?? ''} ${mail?.text ?? ''}`)?.[1];
  assert.ok(token, 'activation link in the invitation email');
  const activated = await http('POST', '/invitations/activate', null, { token, password: 'Activation-Password-2026' });
  assert.equal(activated.status, 201, JSON.stringify(activated.payload));

  // Read back exactly as the Distributor's pages do.
  const after = await row();
  assert.equal(after.adminStatus, 'active');
  assert.equal(after.adminEmail, email);
  assert.equal(after.adminName, 'Asha Activation');
  const invitations = (await http('GET', '/admin/invitations', tokens.bajaj)).payload || [];
  assert.equal(invitations.find((i) => i.email === email)?.status, 'Accepted');
  const tree = (await http('GET', '/hierarchy/network', tokens.bajaj)).payload;
  assert.equal(tree.children.find((n) => n.id === orgId)?.adminStatus, 'Active');
});

test('Invite Administrator duplicates: same business name in the network, pending email and existing account each return a clear 409', async () => {
  const body = (name, email) => ({
    businessType: 'BUILDER',
    business: { name, email: `${RUN}-dupbiz-${Date.now()}@network.test`, phone: '9000000000', city: 'Pune', state: 'Maharashtra' },
    admin: { fullName: 'Dup Admin', email, mobile: '9000000000' },
  });
  const first = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, body(`${RUN} Dup Builder`, `${RUN}-dup1@network.test`));
  assert.equal(first.status, 201, JSON.stringify(first.payload));

  // Name clash (case and spaces ignored), including an existing Organisation's name.
  for (const name of [`  ${RUN} dup builder `, `${RUN} Dupal`]) {
    const res = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, body(name, `${RUN}-dup-${Math.random()}@network.test`));
    assert.equal(res.status, 409, JSON.stringify(res.payload));
    assert.equal(res.payload.message, 'A business with this name already exists in your network.');
  }
  const pending = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, body(`${RUN} Dup Two`, `${RUN}-dup1@network.test`));
  assert.equal(pending.status, 409);
  assert.equal(pending.payload.message, 'This email already has a pending invitation.');
  const account = await http('POST', '/admin/invitations/create-business-with-admin', tokens.bajaj, body(`${RUN} Dup Three`, `${RUN}-dupal@network.test`.toLowerCase()));
  assert.equal(account.status, 409);
  assert.equal(account.payload.message, 'An account with this email already exists.');
  // Nothing was created by the refused attempts.
  const names = ((await http('GET', '/builders', tokens.bajaj)).payload || []).map((b) => b.name);
  assert.ok(!names.includes(`${RUN} Dup Two`) && !names.includes(`${RUN} Dup Three`));
});

test('Distributor view-only below its businesses: 403 on building/editing; Org/Builder admins still build in their own branch', async () => {
  const forbidden = [
    ['POST', '/organisations', { name: `${RUN} VO Sub`, isSubOrganisation: true, parentOrganisationId: id('dupal') }],
    ['POST', '/builders', { name: `${RUN} VO Builder`, organisationId: id('dupal') }],
    ['POST', '/builders', { name: `${RUN} VO Sub-builder`, isSubBuilder: true, parentBuilderId: id('builder') }],
    ['PATCH', `/builders/${id('builder')}`, { city: 'Changed' }],
    ['PATCH', `/builders/${id('subbuilder')}`, { city: 'Changed' }],
    ['POST', '/societies', { name: `${RUN} VO Society`, organisationId: id('dupal') }],
    ['PATCH', `/societies/${id('soc-dupal')}`, { name: 'Changed' }],
    ['POST', '/towers', { societyId: id('soc-dupal'), name: 'VO Tower' }],
    ['PATCH', `/towers/${id('tower-dupal')}`, { name: 'Changed' }],
    ['DELETE', `/towers/${id('tower-dupal')}`, undefined],
    ['POST', '/flats', { towerId: id('tower-dupal'), floorNumber: 2, flatNumber: '201' }],
    ['POST', '/flats/bulk', { towerId: id('tower-dupal'), floors: 1, flatsPerFloor: 1 }],
    ['PATCH', `/flats/${id('flat-dupal')}`, { flatNumber: '999' }],
    ['DELETE', `/flats/${id('flat-dupal')}`, undefined],
    ['POST', `/societies/${id('soc-dupal')}/appoint-head`, { fullName: 'X', email: `${RUN}-vo-head@network.test`, temporaryPassword: 'Temporary-Head-Pass-1' }],
    ['POST', `/societies/${id('soc-dupal')}/replace-head`, { fullName: 'X', email: `${RUN}-vo-head2@network.test` }],
    ['POST', `/societies/${id('soc-dupal')}/head/reset-password`, {}],
    ['POST', `/societies/${id('soc-dupal')}/revoke-head`, {}],
    ['POST', '/residential/residents', { flatId: id('flat-dupal') }],
    ['POST', '/residential/approvals/any-id/approve', {}],
    ['POST', '/residential/approvals/any-id/reject', { reason: 'x' }],
  ];
  for (const [method, route, body] of forbidden) {
    const res = await http(method, route, tokens.bajaj, body);
    assert.equal(res.status, 403, `${method} ${route} → ${res.status} ${JSON.stringify(res.payload)}`);
  }
  // Nothing changed.
  assert.equal((await ds.getRepository('Tower').findOne({ where: { id: id('tower-dupal') } })).name, 'dupal Tower');

  // The Distributor keeps: edit its own top-level business, read everything.
  const ownEdit = await http('PATCH', `/organisations/${id('dupal')}`, tokens.bajaj, { contact: '9000000001' });
  assert.equal(ownEdit.status, 200, JSON.stringify(ownEdit.payload));
  assert.equal((await http('GET', `/towers/${id('tower-dupal')}`, tokens.bajaj)).status, 200);

  // Org / Builder admins still build in their own branch.
  const society = await http('POST', '/societies', tokens.dupal, { name: `${RUN} Org Built Society`, organisationId: id('dupal') });
  assert.equal(society.status, 201, JSON.stringify(society.payload));
  const tower = await http('POST', '/towers', tokens.dupal, { societyId: society.payload.id, name: 'Org Tower' });
  assert.equal(tower.status, 201, JSON.stringify(tower.payload));
  const builderSociety = await http('POST', '/societies', tokens.builder, { name: `${RUN} Builder Built Society`, builderId: id('builder') });
  assert.equal(builderSociety.status, 201, JSON.stringify(builderSociety.payload));
  const builderEdit = await http('PATCH', `/builders/${id('builder')}`, tokens.dupal, { city: 'Nashik' });
  assert.equal(builderEdit.status, 200, JSON.stringify(builderEdit.payload));
});

test('Society Head: network brand in the credentials email and on already-sent activation links; builder-society head gets the Distributor brand', async () => {
  MailService.testOutbox.length = 0;
  const appoint = await http('POST', `/societies/${id('soc-dupal')}/appoint-head`, tokens.dupal, {
    fullName: 'Head Person', email: `${RUN}-head@network.test`, mobile: '9000000000', temporaryPassword: 'Temporary-Head-Pass-1',
  });
  assert.equal(appoint.status, 201, JSON.stringify(appoint.payload));
  const mail = MailService.testOutbox.at(-1);
  assert.equal(mail.subject, `${RUN} Bajaj Industries — Your Society Head account`);

  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));
  const verify = async (societyKey) => {
    const raw = `${RUN}-${societyKey}-token`;
    await save('Invitation', {
      tokenHash: crypto.createHash('sha256').update(raw).digest('hex'), email: `${RUN}-${societyKey}-h@network.test`, mobile: '',
      distributorId: id(`soc-${societyKey}`), societyId: id(`soc-${societyKey}`), companyName: 'Head', role: 'society_admin',
      expiresAt: new Date(Date.now() + 3600_000), status: 'Pending',
    });
    return (await http('POST', '/invitations/verify', null, { token: raw })).payload;
  };
  const network = await verify('builder');
  assert.equal(network.role, 'society_admin');
  assert.equal(network.societyId, id('soc-builder'));
  assert.equal(network.inDistributorNetwork, true);
  assert.equal(network.brandName, `${RUN} Bajaj Industries`);
  const independent = await verify('indep');
  assert.equal(independent.inDistributorNetwork, false);
  assert.equal(independent.brandName, 'SAARK BMS');

  // A Builder society's head gets the Distributor brand (was "hierarchy is inconsistent").
  const brand = await http('GET', '/distributors/workspace/branding', tokens.builderHead);
  assert.equal(brand.status, 200, JSON.stringify(brand.payload));
  assert.equal(brand.payload.distributorId, id('bajaj'));
});

test('Recent activity (/audit-logs) follows the same branch scope; a builder admin no longer sees its organisation\'s other activity', async () => {
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));
  await save('AuditLog', { userName: 'fixture', actionType: 'UPDATE', entityType: 'society', entityId: id('soc-builder'), societyId: id('soc-builder'), distributorId: id('bajaj') });
  await save('AuditLog', { userName: 'fixture', actionType: 'UPDATE', entityType: 'organisation', entityId: id('dupal'), organisationId: id('dupal'), distributorId: id('bajaj') });
  await save('AuditLog', { userName: 'fixture', actionType: 'UPDATE', entityType: 'organisation', entityId: id('sibling'), organisationId: id('sibling'), distributorId: id('bajaj') });
  const seen = async (key) => new Set(((await http('GET', '/audit-logs?limit=500', tokens[key])).payload || []).map((l) => l.entityId));
  const builder = await seen('builder');
  assert.ok(builder.has(id('soc-builder')));
  assert.ok(!builder.has(id('dupal')) && !builder.has(id('sibling')));
  const dupal = await seen('dupal');
  assert.ok(dupal.has(id('dupal')) && dupal.has(id('soc-builder')));
  assert.ok(!dupal.has(id('sibling')));
  const bajaj = await seen('bajaj');
  assert.ok(bajaj.has(id('sibling')) && bajaj.has(id('soc-builder')));
  assert.ok(!(await seen('other')).has(id('dupal')));
});

test('Tests never reach SMTP: MailService uses the in-memory transport', () => {
  assert.equal(process.env.MAIL_TRANSPORT, 'test');
  const svc = new MailService();
  assert.equal(svc.transporter.transporter.name, 'in-memory-test');
});
