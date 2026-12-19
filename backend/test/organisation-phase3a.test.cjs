require('./helpers/test-env.cjs');
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, BadRequestException, UnauthorizedException } = require('@nestjs/common');
const { OrganisationsService } = require('../dist/organisations/organisations.service');
const { DistributorsService } = require('../dist/distributors/distributors.service');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');

const platform = {
  userId: 'super-user', username: 'superadmin',
  activeAssignment: { id: 'platform-assignment', role: 'super_admin', distributorId: null, organisationId: null },
  assignments: [{ id: 'platform-assignment', role: 'super_admin' }],
  workspace: { portal: 'platform_admin', assignmentId: 'platform-assignment' },
};
const distributor = (id) => ({
  userId: 'dist-user', username: 'dist-admin',
  activeAssignment: { id: 'dist-assignment', role: 'distributor_admin', distributorId: id, organisationId: null },
  assignments: [{ id: 'dist-assignment', role: 'distributor_admin', distributorId: id }],
  workspace: { portal: 'distributor', assignmentId: 'dist-assignment', distributorId: id },
});
const organisationAdmin = (id) => ({
  userId: 'org-user', username: 'org-admin',
  activeAssignment: { id: 'org-assignment', role: 'organisation_admin', distributorId: null, organisationId: id },
  assignments: [{ id: 'org-assignment', role: 'organisation_admin', organisationId: id }],
  workspace: { portal: 'organisation', assignmentId: 'org-assignment', organisationId: id },
});

function queryBuilder(count = 0, rawCount = '0') {
  const calls = [];
  const qb = {};
  for (const method of ['where', 'andWhere', 'innerJoin', 'leftJoin', 'orderBy', 'select']) {
    qb[method] = (...args) => { calls.push([method, ...args]); return qb; };
  }
  qb.getCount = async () => count;
  qb.getRawOne = async () => ({ count: rawCount });
  qb.calls = calls;
  return qb;
}

function makeService(rows, { childCount = 0, overviewCounts = {} } = {}) {
  const repo = {
    find: async () => rows.filter((row) => !row.deletedAt),
    findOne: async ({ where }) => rows.find((row) =>
      (!where.id || row.id === where.id) &&
      (!where.name || row.name === where.name) &&
      (where.distributorId === undefined || row.distributorId === where.distributorId) &&
      (where.parentOrganisationId === undefined || row.parentOrganisationId === where.parentOrganisationId)),
    count: async () => childCount,
    create: (value) => ({ id: `created-${rows.length + 1}`, isEnabled: true, ...value }),
    save: async (value) => value,
  };
  const audit = { log: async () => {} };
  const orgIds = rows.map((row) => row.id);
  const orgs = {
    find: async () => rows.filter((row) => orgIds.includes(row.id)),
  };
  return new OrganisationsService(
    repo,
    { findOne: async ({ where }) => ({ id: where.id, isEnabled: true, organisationsLimit: 10 }) },
    { count: async () => overviewCounts.builders ?? 0, find: async () => [] },
    { count: async () => overviewCounts.projects ?? 0, find: async () => [] },
    { find: async () => overviewCounts.societyRows ?? [], count: async () => overviewCounts.societies ?? 0 },
    { createQueryBuilder: () => queryBuilder(overviewCounts.towers ?? 0) },
    { createQueryBuilder: () => queryBuilder(overviewCounts.flats ?? 0) },
    { createQueryBuilder: () => queryBuilder(overviewCounts.equipment ?? 0) },
    {},
    { createQueryBuilder: () => queryBuilder(0, String(overviewCounts.residents ?? 0)) },
    {},
    audit,
  );
}

test('independent and distributor-managed organisations can be created without dummy distributors', async () => {
  const rows = [];
  const service = makeService(rows);
  const independent = await service.create(platform, { name: 'Independent Org' });
  assert.equal(independent.distributorId, null);
  const managed = await service.create(distributor('dist-1'), { name: 'Managed Org' });
  assert.equal(managed.distributorId, 'dist-1');
});

test('exactly five direct sub-organisations are allowed and the sixth is rejected', async () => {
  const parent = { id: 'parent', name: 'Parent', distributorId: 'dist-1', parentOrganisationId: null, isEnabled: true };
  const rows = [parent];
  const repoService = makeService(rows, { childCount: 0 });
  for (let i = 0; i < 5; i += 1) {
    const child = await repoService.create(platform, { name: `Child ${i}`, parentOrganisationId: 'parent', isSubOrganisation: true });
    rows.push({ ...child, parentOrganisationId: 'parent' });
  }
  const limited = makeService(rows, { childCount: 5 });
  await assert.rejects(
    limited.create(platform, { name: 'Child 6', parentOrganisationId: 'parent', isSubOrganisation: true }),
    BadRequestException,
  );
});

test('nested sub-organisations are rejected and sub-organisation admins cannot create them', async () => {
  const root = { id: 'root', name: 'Root', distributorId: null, parentOrganisationId: null, isEnabled: true };
  const child = { id: 'child', name: 'Child', distributorId: null, parentOrganisationId: 'root', isEnabled: true };
  const service = makeService([root, child]);
  await assert.rejects(
    service.create(platform, { name: 'Nested', parentOrganisationId: 'child' }),
    BadRequestException,
  );
  await assert.rejects(
    service.create(organisationAdmin('child'), { name: 'Nested' }),
    ForbiddenException,
  );
});

test('parent organisation sees its child network while a child cannot see parent, sibling or foreign networks', async () => {
  const rows = [
    { id: 'parent', name: 'Parent', distributorId: 'dist-1', parentOrganisationId: null },
    { id: 'child', name: 'Child', distributorId: 'dist-1', parentOrganisationId: 'parent' },
    { id: 'sibling', name: 'Sibling', distributorId: 'dist-1', parentOrganisationId: 'parent' },
    { id: 'foreign', name: 'Foreign', distributorId: 'dist-2', parentOrganisationId: null },
  ];
  const service = makeService(rows);
  assert.deepEqual((await service.getAuthorisedNetwork(organisationAdmin('parent'))).map((row) => row.id), ['parent', 'child', 'sibling']);
  assert.deepEqual((await service.getAuthorisedNetwork(organisationAdmin('child'))).map((row) => row.id), ['child']);
  await assert.rejects(service.findOne(organisationAdmin('child'), 'parent'), ForbiddenException);
  await assert.rejects(service.findOne(distributor('dist-1'), 'foreign'), ForbiddenException);
});

test('organisation overview returns actual scoped hierarchy counts', async () => {
  const rows = [{ id: 'org-1', name: 'Org', distributorId: null, parentOrganisationId: null }];
  const service = makeService(rows, {
    overviewCounts: {
      societyRows: [{ id: 'soc-1' }], societies: 1, towers: 2, flats: 8,
      equipment: 3, residents: 4, builders: 2, projects: 1,
    },
  });
  assert.deepEqual(await service.getOverview(platform, 'org-1'), {
    organisationId: 'org-1', parentOrganisationId: null, subOrganisations: 0, builders: 2, projects: 1,
    societies: 1, towers: 2, flats: 8, equipment: 3, residents: 4,
  });
});

test('organisation portal validates the active organisation assignment', async () => {
  const user = {
    id: 'u1', username: 'org-admin', email: 'org@example.invalid', fullName: 'Org Admin', isEnabled: true,
    assignments: [{ id: 'org-assignment', role: 'organisation_admin', organisationId: 'org-1', isEnabled: true, deletedAt: null }],
  };
  const strategy = new JwtStrategy({ findOne: async () => user }, { findOne: async () => null });
  const authorised = await strategy.validate({ sub: 'u1', workspace: { portal: 'organisation', assignmentId: 'org-assignment' } });
  assert.equal(authorised.workspace.portal, 'organisation');
  assert.equal(authorised.activeAssignment.organisationId, 'org-1');
  await assert.rejects(strategy.validate({ sub: 'u1', workspace: { portal: 'organisation', assignmentId: 'missing' } }), UnauthorizedException);
});

test('organisation branding inherits distributor branding or falls back to SAARK', async () => {
  const audit = { log: async () => {} };
  const distributorBranding = new DistributorsService(
    { findOne: async () => ({ id: 'dist-1', name: 'Network', bmsDisplayName: 'Network BMS', logoUrl: 'https://example.invalid/logo.png', primaryColor: '#123456' }) },
    { findOne: async () => ({ id: 'org-1', distributorId: 'dist-1' }) },
    audit,
    { findOne: async () => null },
  );
  assert.equal((await distributorBranding.workspaceBranding(organisationAdmin('org-1'))).companyName, 'Network');
  const independentBranding = new DistributorsService(
    { findOne: async () => null },
    { findOne: async () => ({ id: 'org-1', distributorId: null }) },
    audit,
    { findOne: async () => null },
  );
  assert.equal((await independentBranding.workspaceBranding(organisationAdmin('org-1'))).companyName, 'SAARK');
});
