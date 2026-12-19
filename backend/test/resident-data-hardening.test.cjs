require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { ResidentialService } = require('../dist/residential/residential.service');
const { FlatsService } = require('../dist/flats/flats.service');
const { UsersService } = require('../dist/users/users.service');
const { TowersService } = require('../dist/towers/towers.service');
const { toSafeMembership } = require('../dist/residential/membership-response');

// 2026-12-15 stabilisation: membership responses must never carry verification secrets,
// and resident metrics must count distinct approved, verified residents in scope.

const SECRET_FIELDS = ['verificationCodeHash', 'verificationExpiresAt', 'passwordHash', 'deletedAt', 'createdBy', 'updatedBy'];
const assertNoSecrets = (value) => {
  const json = JSON.stringify(value);
  for (const field of SECRET_FIELDS) assert.ok(!json.includes(`"${field}"`), `${field} must not be returned`);
  assert.ok(!json.includes('secret-hash-value'));
};

const distributor = (distributorId) => ({
  userId: `admin-${distributorId}`, username: `admin-${distributorId}`,
  activeAssignment: { id: `a-${distributorId}`, role: 'distributor_admin', distributorId },
  workspace: { portal: 'distributor', assignmentId: `a-${distributorId}`, distributorId },
  assignments: [{ id: `a-${distributorId}`, role: 'distributor_admin', distributorId }],
});
const society = { id: 'soc-1', organisationId: 'org-1', builderId: null, distributorId: 'dist-1' };
const membership = (overrides = {}) => ({
  id: 'mem-1', userId: 'user-1', societyId: 'soc-1', towerId: 'tower-1', flatId: 'flat-1', floorNumber: 1, flatNumber: '101',
  residentType: 'Owner', emailVerified: true, status: 'Pending Approval', approvedBy: null, approvedAt: null, rejectionReason: null,
  verificationCodeHash: 'secret-hash-value', verificationExpiresAt: new Date(), createdBy: 'x', updatedBy: 'y', deletedAt: null,
  createdAt: new Date(), updatedAt: new Date(), isEnabled: true, ...overrides,
});

test('safe membership serializer is an explicit allow-list', () => {
  const safe = toSafeMembership(membership());
  assertNoSecrets(safe);
  assert.equal(safe.status, 'Pending Approval');
  assert.equal(safe.flatNumber, '101');
});

test('pending approvals omit verification secrets', async () => {
  const service = new ResidentialService(
    { find: async () => [membership()] },
    { findOne: async () => society },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1', name: 'Tower 1' }) },
    {},
    { findOne: async () => ({ id: 'user-1', fullName: 'Applicant', email: 'a@example.test', contactNumber: '-', passwordHash: 'secret-hash-value' }) },
    {}, {},
  );
  const rows = await service.getPendingApprovals(distributor('dist-1'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fullName, 'Applicant');
  assertNoSecrets(rows);
});

test('my membership omits verification secrets', async () => {
  const resident = { userId: 'user-1', activeAssignment: { role: 'viewer', societyId: 'soc-1', flatId: 'flat-1' }, assignments: [] };
  const service = new ResidentialService(
    { findOne: async () => membership({ status: 'Pending Verification', emailVerified: false }) },
    { findOne: async () => society }, { findOne: async () => ({ id: 'tower-1', name: 'Tower 1' }) }, {}, {}, {}, {},
  );
  assertNoSecrets(await service.getMyMembership(resident));
});

test('membership rejection response omits verification secrets', async () => {
  const service = new ResidentialService(
    { findOne: async () => membership(), save: async (m) => m },
    { findOne: async () => society },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
    { findOne: async () => ({ id: 'flat-1', towerId: 'tower-1', floorNumber: 1, flatNumber: '101' }) },
    {}, {}, { log: async () => undefined },
  );
  const result = await service.rejectMembership(distributor('dist-1'), 'mem-1', 'Not a resident');
  assert.equal(result.status, 'Rejected');
  assertNoSecrets(result);
});

test('flat detail residents omit verification secrets and expose only explicit user fields', async () => {
  const service = new FlatsService(
    { findOne: async () => ({ id: 'flat-1', towerId: 'tower-1', floorNumber: 1, flatNumber: '101' }) },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1', name: 'Tower 1' }) },
    { findOne: async () => society },
    { find: async () => [] },
    {},
    { find: async () => [membership({ status: 'Approved', approvedAt: new Date() })] },
    { find: async () => [{ id: 'user-1', fullName: 'Resident', email: 'r@example.test', contactNumber: '1', passwordHash: 'secret-hash-value' }] },
  );
  const flat = await service.findOne(distributor('dist-1'), 'flat-1');
  assert.equal(flat.residents.length, 1);
  assert.equal(flat.residents[0].fullName, 'Resident');
  assertNoSecrets(flat);
});

function metricsService(rawByStatus, societyRow = society) {
  const calls = [];
  const makeQb = () => {
    const qb = { status: null };
    for (const m of ['where', 'innerJoin', 'select', 'addSelect']) qb[m] = (...a) => { calls.push([m, ...a]); return qb; };
    qb.andWhere = (clause, params) => { calls.push(['andWhere', clause, params]); if (params && params.status) qb.status = params.status; return qb; };
    qb.getRawOne = async () => rawByStatus[qb.status];
    return qb;
  };
  const dataSource = {
    getRepository: (entity) => ({
      createQueryBuilder: makeQb,
      findOne: async () => (entity.name === 'Tower' ? { id: 'tower-1', societyId: 'soc-1' } : societyRow),
    }),
  };
  return { calls, service: new UsersService({}, {}, {}, {}, {}, dataSource) };
}

test('resident metrics count distinct approved, verified residents and separate memberships/flats/pending', async () => {
  const { service, calls } = metricsService({ Approved: { residents: '2', memberships: '3', occupiedFlats: '3' }, 'Pending Approval': { pending: '1' } });
  const result = await service.findResidentCount(distributor('dist-1'), 'soc-1');
  assert.deepEqual(result, { count: 2, residents: 2, memberships: 3, occupiedFlats: 3, pendingApprovals: 1 });
  const json = JSON.stringify(calls);
  assert.ok(json.includes('COUNT(DISTINCT m.userId)'));
  assert.ok(json.includes('m.emailVerified = :verified'));
  assert.ok(json.includes('m.deletedAt IS NULL'));
  assert.ok(json.includes('"status":"Approved"'));
  assert.ok(json.includes('requestedSocietyId'));
  assert.ok(!json.includes('"role"'), 'must not count role assignments');
});

test('resident metrics reject a society or tower outside the active Distributor network', async () => {
  const { service } = metricsService({});
  await assert.rejects(service.findResidentCount(distributor('dist-2'), 'soc-1'), ForbiddenException);
  await assert.rejects(service.findResidentCount(distributor('dist-2'), undefined, 'tower-1'), ForbiddenException);
});

test('resident metrics return zero without a scope for workspaces lacking one', async () => {
  const { service } = metricsService({});
  const unscoped = { userId: 'u', activeAssignment: { role: 'distributor_admin', distributorId: null }, assignments: [] };
  assert.deepEqual(await service.findResidentCount(unscoped), { count: 0, residents: 0, memberships: 0, occupiedFlats: 0, pendingApprovals: 0 });
});

test('tower resident counts are distinct residents, with memberships reported separately', async () => {
  const qb = {};
  for (const m of ['where', 'andWhere', 'innerJoin', 'leftJoin', 'orderBy']) qb[m] = () => qb;
  qb.getMany = async () => [{ id: 'tower-1', societyId: 'soc-1', name: 'Tower 1' }];
  const service = new TowersService(
    { createQueryBuilder: () => qb },
    { findOne: async () => society, find: async () => [society] },
    { count: async () => 0 },
    { count: async () => 2 },
    {}, {},
    { find: async () => [{ id: 'm1', userId: 'user-1' }, { id: 'm2', userId: 'user-1' }] },
  );
  const [tower] = await service.findAll({ userId: 'sa', activeAssignment: { role: 'super_admin' }, assignments: [{ role: 'super_admin' }], workspace: { portal: 'platform_admin' } });
  assert.equal(tower.residentsCount, 1);
  assert.equal(tower.membershipsCount, 2);
});
