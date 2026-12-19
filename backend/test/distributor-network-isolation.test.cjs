require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { OrganisationsService } = require('../dist/organisations/organisations.service');
const { SocietiesService } = require('../dist/societies/societies.service');
const { TowersService } = require('../dist/towers/towers.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { AuditLogsService } = require('../dist/audit-logs/audit-logs.service');
const { UsersService } = require('../dist/users/users.service');
const { HierarchyService } = require('../dist/hierarchy/hierarchy.service');

const distributorUser = {
  userId: 'user-1', username: 'tester',
  activeAssignment: { id: 'assignment-1', role: 'distributor_admin', distributorId: 'dist-1' },
  workspace: { portal: 'distributor', assignmentId: 'assignment-1', distributorId: 'dist-1' },
  assignments: [{ id: 'assignment-1', role: 'distributor_admin', distributorId: 'dist-1' }],
};

function queryBuilder(rows = [], raw = { count: '2' }) {
  const calls = [];
  const qb = {};
  for (const method of ['where', 'andWhere', 'orderBy', 'take', 'innerJoin', 'leftJoin', 'select']) {
    qb[method] = (...args) => { calls.push([method, ...args]); return qb; };
  }
  qb.getMany = async () => rows;
  qb.getCount = async () => rows.length;
  qb.getRawOne = async () => raw;
  qb.calls = calls;
  return qb;
}

test('distributor list endpoints constrain organisations, societies, towers, devices and activity to the active network', async () => {
  const cases = [
    [new OrganisationsService({ createQueryBuilder: () => queryBuilder([]) }, {}, {}, {}, {}), 'findAll', []],
    [new SocietiesService({ createQueryBuilder: () => queryBuilder([]) }, {}, {}, {}, {}, {}, {}), 'findAll', []],
    [new TowersService({ createQueryBuilder: () => queryBuilder([]) }, {}, {}, {}, {}, {}, {}), 'findAll', []],
    [new DevicesService({ createQueryBuilder: () => queryBuilder([]) }, {}, {}, {}, {}, {}, {}), 'findAll', []],
    [new AuditLogsService({ createQueryBuilder: () => queryBuilder([]) }), 'findAll', []],
  ];
  for (const [service, method, extra] of cases) {
    let qb;
    service.repo.createQueryBuilder = () => (qb = queryBuilder([]));
    await service[method](distributorUser, ...extra);
    const clauses = qb.calls.filter(([name]) => name === 'andWhere').map(([, clause]) => clause);
    assert.ok(clauses.some((clause) => /distributorId|distributor_id/.test(clause)), `${service.constructor.name} must scope by distributor`);
    assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('dist-1')), `${service.constructor.name} must use the active distributor id`);
  }
});

test('organization creation cannot select a different distributor and organization updates cannot re-parent in distributor workspace', async () => {
  const repo = { findOne: async () => ({ id: 'org-1', distributorId: 'dist-1' }), save: async () => assert.fail('must not save') };
  const service = new OrganisationsService(repo, {}, {}, {}, {});
  await assert.rejects(service.create(distributorUser, { distributorId: 'dist-2', name: 'Foreign' }), ForbiddenException);
  await assert.rejects(service.update(distributorUser, 'org-1', { distributorId: 'dist-2' }), ForbiddenException);
});

test('society and tower creation reject foreign parents and tower update rejects foreign re-parenting', async () => {
  const societyService = new SocietiesService(
    { findOne: async () => null },
    { findOne: async () => ({ id: 'org-foreign', distributorId: 'dist-2', isEnabled: true }) },
    {}, {}, {}, {}, {},
  );
  await assert.rejects(societyService.create(distributorUser, { organisationId: 'org-foreign', name: 'Foreign' }), ForbiddenException);

  const towerService = new TowersService(
    {},
    { findOne: async () => ({ id: 'soc-foreign', distributorId: 'dist-2', organisationId: 'org-2', isEnabled: true }) },
    {}, {}, {}, {}, {},
  );
  await assert.rejects(towerService.create(distributorUser, { societyId: 'soc-foreign', name: 'Foreign' }), ForbiddenException);
  towerService.repo.findOne = async () => ({ id: 'tower-1', societyId: 'soc-1' });
  towerService.socRepo.findOne = async () => ({ id: 'soc-1', distributorId: 'dist-1', organisationId: 'org-1' });
  await assert.rejects(towerService.update(distributorUser, 'tower-1', { societyId: 'soc-foreign' }), ForbiddenException);
});

test('device creation and update reject foreign tower scope', async () => {
  const dataSource = {
    transaction: async (work) => work({
      findOne: async (entity) => entity.name === 'Tower'
        ? { id: 'tower-foreign', societyId: 'soc-foreign', isEnabled: true }
        : { id: 'soc-foreign', distributorId: 'dist-2', organisationId: 'org-2' },
    }),
  };
  const service = new DevicesService({}, {}, {}, {}, {}, dataSource, {});
  await assert.rejects(service.create(distributorUser, {
    towerId: 'tower-foreign', name: 'Foreign', macAddress: 'AA:BB:CC:DD:EE:FF',
    slaveAddress: '1', dataAddress: '1', fetchingInterval: 1, registerCount: 1,
  }), ForbiddenException);

  service.repo.findOne = async () => ({ id: 'device-1', towerId: 'tower-1' });
  service.towerRepo.findOne = async ({ where }) => ({ id: where.id, societyId: where.id === 'tower-1' ? 'soc-1' : 'soc-foreign' });
  service.socRepo.findOne = async ({ where }) => ({
    id: where.id,
    distributorId: where.id === 'soc-1' ? 'dist-1' : 'dist-2',
    organisationId: where.id === 'soc-1' ? 'org-1' : 'org-2',
  });
  await assert.rejects(service.update(distributorUser, 'device-1', { towerId: 'tower-foreign' }), ForbiddenException);
});

test('resident count aggregation for distributor workspace scopes approved memberships to its descendant societies', async () => {
  // 2026-12-15: resident metrics moved from viewer role assignments to approved memberships.
  const qb = queryBuilder([], { residents: '3', memberships: '4', occupiedFlats: '3', pending: '1' });
  qb.addSelect = (...args) => { qb.calls.push(['addSelect', ...args]); return qb; };
  const service = new UsersService({}, {}, {}, {}, {}, { getRepository: () => ({ createQueryBuilder: () => qb }) });
  assert.deepEqual(await service.findResidentCount(distributorUser), { count: 3, residents: 3, memberships: 4, occupiedFlats: 3, pendingApprovals: 1 });
  const clauses = qb.calls.filter(([name]) => name === 'andWhere').map(([, clause]) => clause);
  assert.ok(clauses.some((clause) => clause.includes('organisations') && clause.includes('builders')));
  assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('dist-1')));
});

test('distributor hierarchy statistics count only accounts assigned within its network', async () => {
  const qb = queryBuilder([], { count: '4' });
  const service = new HierarchyService({}, {}, {}, {}, {}, { count: async () => assert.fail('global user count must not be used') }, {
    createQueryBuilder: () => qb,
  });
  service.getTree = async () => [{
    id: 'dist-1', children: [{ id: 'org-1', children: [{ id: 'soc-1', children: [] }] }],
  }];
  const stats = await service.getStats(distributorUser);
  assert.equal(stats.users, 4);
  assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('org-1')));
  assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('soc-1')));
  assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('dist-1')));
});
