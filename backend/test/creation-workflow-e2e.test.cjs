require('./helpers/test-env.cjs');
require('reflect-metadata');

const dbPath = require('./helpers/isolated-db.cjs').useIsolatedDatabase('creation');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const sqlite3 = require('sqlite3');
const { ValidationPipe } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');

// Test-owned fixtures inserted into the temporary database copy in before(),
// so the suite does not depend on records that exist only in one developer's
// local database.
const distributorId = 'e2e-local-distributor';
const parentOrganisationId = 'e2e-parent-organisation';
const builderOrganisationId = 'e2e-builder-organisation';
const parentBuilderId = 'e2e-parent-builder';

let app;

let baseUrl;
let sqlite;

const user = {
  userId: 'creation-e2e-user', username: 'creation-e2e', email: 'creation-e2e@example.test', fullName: 'Creation E2E',
  activeAssignment: { id: 'creation-e2e-assignment', role: 'distributor_admin', distributorId, organisationId: null, builderId: null, societyId: null, towerId: null, flatId: null },
  assignments: [],
  workspace: { portal: 'distributor', assignmentId: 'creation-e2e-assignment', role: 'distributor_admin', distributorId, organisationId: null, builderId: null, societyId: null, towerId: null, flatId: null },
};

const distributorAssignment = { ...user.activeAssignment };
/** Switch the signed-in workspace (the overridden JWT guard returns `user`). */
function actAs(role, scope = {}) {
  const assignment = role === 'distributor_admin'
    ? { ...distributorAssignment }
    : { id: `creation-e2e-${role}`, role, distributorId, organisationId: null, builderId: null, societyId: null, towerId: null, flatId: null, ...scope };
  user.activeAssignment = assignment;
  user.workspace = { ...assignment, portal: role === 'distributor_admin' ? 'distributor' : 'organisation', assignmentId: assignment.id };
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => sqlite.run(sql, params, error => error ? reject(error) : resolve()));
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => sqlite.get(sql, params, (error, row) => error ? reject(error) : resolve(row)));
}

async function request(route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const payload = await response.json();
  return { status: response.status, payload };
}

async function getRequest(route) {
  const response = await fetch(`${baseUrl}${route}`, { headers: { accept: 'application/json' } });
  const payload = await response.json();
  return { status: response.status, payload };
}

before(async () => {
  sqlite = new sqlite3.Database(dbPath);

  const fixtureNow = new Date().toISOString();
  await run(`insert or ignore into distributors (id,created_at,updated_at,is_enabled,deleted_at,name,owner_name,organisations_limit) values (?,?,?,?,?,?,?,?)`, [distributorId, fixtureNow, fixtureNow, 1, null, 'E2E Local Distributor', 'E2E Owner', 25]);
  for (const [id, name] of [[parentOrganisationId, 'E2E Parent Organisation'], [builderOrganisationId, 'E2E Builder Organisation']]) {
    await run(`insert or ignore into organisations (id,created_at,updated_at,is_enabled,deleted_at,distributor_id,name,device_limit,is_paid) values (?,?,?,?,?,?,?,?,?)`, [id, fixtureNow, fixtureNow, 1, null, distributorId, name, 100, 0]);
  }
  await run(`insert or ignore into builders (id,created_at,updated_at,is_enabled,deleted_at,name,distributor_id,organisation_id) values (?,?,?,?,?,?,?,?)`, [parentBuilderId, fixtureNow, fixtureNow, 1, null, 'E2E Parent Builder', distributorId, builderOrganisationId]);

  const foreignDistributorId = 'e2e-foreign-distributor';
  const foreignOrganisationId = 'e2e-foreign-organisation';
  const foreignBuilderId = 'e2e-foreign-builder';
  const now = new Date().toISOString();
  await run(`insert into distributors (id,created_at,updated_at,is_enabled,deleted_at,name,owner_name,organisations_limit) values (?,?,?,?,?,?,?,?)`, [foreignDistributorId, now, now, 1, null, 'Foreign E2E Distributor', 'Foreign Owner', 10]);
  await run(`insert into organisations (id,created_at,updated_at,is_enabled,deleted_at,distributor_id,name,device_limit,is_paid) values (?,?,?,?,?,?,?,?,?)`, [foreignOrganisationId, now, now, 1, null, foreignDistributorId, 'Foreign E2E Organisation', 100, 0]);
  await run(`insert into builders (id,created_at,updated_at,is_enabled,deleted_at,name,distributor_id,organisation_id) values (?,?,?,?,?,?,?,?)`, [foreignBuilderId, now, now, 1, null, 'Foreign E2E Builder', foreignDistributorId, foreignOrganisationId]);

  const { Test } = require('@nestjs/testing');
  const { AppModule } = require('../dist/app.module');
  const { JwtAuthGuard } = require('../dist/common/guards/jwt-auth.guard');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(JwtAuthGuard)
    .useValue({ canActivate: context => { context.switchToHttp().getRequest().user = user; return true; } })
    .compile();
  app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  await app.listen(0);
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  if (app) await app.close();
  if (sqlite) await new Promise((resolve, reject) => sqlite.close(e => e ? reject(e) : resolve()));
});

test('real HTTP creation preserves child relationships and rejects unsafe fallback', async () => {
  // The Distributor oversees: it cannot create Sub-organisations or Sub-builders
  // (owner rule, 2026-12-19). The owning Organisation admin creates them.
  actAs('distributor_admin');
  const distributorChildOrg = await request('/organisations', {
    name: `E2E Distributor Child ${Date.now()}`, parentOrganisationId, isSubOrganisation: true,
  });
  assert.equal(distributorChildOrg.status, 403);
  const distributorChildBuilder = await request('/builders', {
    name: `E2E Distributor Child Builder ${Date.now()}`, parentBuilderId, isSubBuilder: true,
  });
  assert.equal(distributorChildBuilder.status, 403);

  actAs('organisation_admin', { organisationId: parentOrganisationId });
  const childOrg = await request('/organisations', {
    name: `E2E Child Organisation ${Date.now()}`,
    parentOrganisationId,
    isSubOrganisation: true,
  });
  assert.equal(childOrg.status, 201);
  assert.equal(childOrg.payload.parentOrganisationId, parentOrganisationId);
  const persistedOrg = await get('select parent_organisation_id from organisations where id = ?', [childOrg.payload.id]);
  assert.equal(persistedOrg.parent_organisation_id, parentOrganisationId);
  actAs('distributor_admin'); // only the Distributor uses invite-administrator
  const orgInviteEmail = `child-org-${Date.now()}@example.test`;
  const orgInvitation = await request(`/organisations/${childOrg.payload.id}/invite-administrator`, {
    fullName: 'Child Organisation Admin',
    email: orgInviteEmail,
    mobile: '9999999999',
  });
  // Sub-organisations have no login (owner rule, 2026-12-19): no administrator invitation is created.
  assert.equal(orgInvitation.status, 400);
  assert.match(orgInvitation.payload.message, /no login/);
  assert.equal(await get('select id from invitations where email = ?', [orgInviteEmail]), undefined);
  actAs('organisation_admin', { organisationId: parentOrganisationId });
  const duplicateOrg = await request('/organisations', {
    name: childOrg.payload.name,
    parentOrganisationId,
    isSubOrganisation: true,
  });
  assert.equal(duplicateOrg.status, 409);

  const unclassifiedChildOrg = await request('/organisations', {
    name: `E2E Unclassified Child Organisation ${Date.now()}`,
    parentOrganisationId,
  });
  assert.equal(unclassifiedChildOrg.status, 400);

  const missingOrgParent = await request('/organisations', { name: `E2E Missing Parent ${Date.now()}`, isSubOrganisation: true });
  assert.equal(missingOrgParent.status, 400);

  const invalidOrgParent = await request('/organisations', { name: `E2E Invalid Parent ${Date.now()}`, parentOrganisationId: 'not-a-parent', isSubOrganisation: true });
  assert.equal(invalidOrgParent.status, 404);

  const foreignOrgParent = await request('/organisations', { name: `E2E Foreign Parent ${Date.now()}`, parentOrganisationId: 'e2e-foreign-organisation', isSubOrganisation: true });
  assert.equal(foreignOrgParent.status, 403);

  actAs('organisation_admin', { organisationId: builderOrganisationId });
  const childBuilder = await request('/builders', {
    name: `E2E Child Builder ${Date.now()}`,
    parentBuilderId,
    isSubBuilder: true,
  });
  assert.equal(childBuilder.status, 201);
  assert.equal(childBuilder.payload.parentBuilderId, parentBuilderId);
  assert.equal(childBuilder.payload.organisationId, builderOrganisationId);
  const persistedBuilder = await get('select parent_builder_id, organisation_id from builders where id = ?', [childBuilder.payload.id]);
  assert.deepEqual(persistedBuilder, { parent_builder_id: parentBuilderId, organisation_id: builderOrganisationId });
  actAs('distributor_admin');
  const builderInviteEmail = `child-builder-${Date.now()}@example.test`;
  const builderInvitation = await request(`/builders/${childBuilder.payload.id}/invite-administrator`, {
    fullName: 'Child Builder Admin', email: builderInviteEmail, mobile: '9999999997',
  });
  // Sub-builders have no login (owner rule, 2026-12-19): no administrator invitation is created.
  assert.equal(builderInvitation.status, 400);
  assert.match(builderInvitation.payload.message, /no login/);
  assert.equal(await get('select id from invitations where email = ?', [builderInviteEmail]), undefined);

  actAs('organisation_admin', { organisationId: builderOrganisationId });
  const unclassifiedChildBuilder = await request('/builders', {
    name: `E2E Unclassified Child Builder ${Date.now()}`,
    parentBuilderId,
  });
  assert.equal(unclassifiedChildBuilder.status, 400);

  const missingBuilderParent = await request('/builders', { name: `E2E Missing Parent Builder ${Date.now()}`, isSubBuilder: true });
  assert.equal(missingBuilderParent.status, 400);

  const invalidBuilderParent = await request('/builders', { name: `E2E Invalid Parent Builder ${Date.now()}`, parentBuilderId: 'not-a-parent', isSubBuilder: true });
  assert.equal(invalidBuilderParent.status, 404);

  const foreignBuilderParent = await request('/builders', { name: `E2E Foreign Parent Builder ${Date.now()}`, parentBuilderId: 'e2e-foreign-builder', isSubBuilder: true });
  assert.equal(foreignBuilderParent.status, 403);

  // The Distributor still reads everything in its network.
  actAs('distributor_admin');
  const childOverview = await getRequest(`/organisations/${childOrg.payload.id}/overview`);
  assert.equal(childOverview.status, 200);
  assert.equal(childOverview.payload.parentOrganisationId, parentOrganisationId);
});

test('Distributor-managed public business applications are disabled in invitation-only mode', async () => {
  const profile = await getRequest(`/public/distributors/${distributorId}/business-application-profile`);
  assert.equal(profile.status, 410);
  const submission = await request('/public/business-applications', {
    distributorId,
    businessType: 'organisation',
    companyName: 'Blocked Public Business',
    contactName: 'Blocked Applicant',
    contactEmail: `blocked-${Date.now()}@example.test`,
    contactMobile: '9999999999',
    operatingRegion: 'Test Region',
  });
  assert.equal(submission.status, 410);
});
