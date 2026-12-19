require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { SocietiesService } = require('../dist/societies/societies.service');
const { FlatsService } = require('../dist/flats/flats.service');

// Regression coverage for the Distributor Society workspace screens (2026-12-15):
// additive head-status/head-history/flat-list fields must keep existing scope enforcement.

const distributor = (distributorId) => ({
  userId: `admin-${distributorId}`, username: `admin-${distributorId}`,
  activeAssignment: { id: `a-${distributorId}`, role: 'distributor_admin', distributorId },
  workspace: { portal: 'distributor', assignmentId: `a-${distributorId}`, distributorId },
  assignments: [{ id: `a-${distributorId}`, role: 'distributor_admin', distributorId }],
});

const society = { id: 'soc-1', organisationId: 'org-1', builderId: null, distributorId: 'dist-1' };
const future = new Date(Date.now() + 86400000);

function societiesService({ assignment, invitation, appointments = [], users = [] }) {
  const byId = new Map(users.map((u) => [u.id, u]));
  const userRepo = {
    findOne: async ({ where }) => byId.get(where.id) ?? null,
    find: async ({ where }) => where.map(({ id }) => byId.get(id)).filter(Boolean),
  };
  return new SocietiesService(
    { findOne: async () => society },
    { findOne: async () => ({ id: 'org-1', parentOrganisationId: null, distributorId: 'dist-1' }) },
    { findOne: async () => null },
    {}, {},
    { findOne: async () => invitation ?? null },
    {}, {},
    { findOne: async () => assignment ?? null },
    {}, {},
    userRepo,
    { find: async () => appointments },
  );
}

test('Head status keeps Active status and exposes a pending replacement invitation', async () => {
  const service = societiesService({
    assignment: { id: 'as-1', userId: 'head-1', societyId: 'soc-1', role: 'society_admin' },
    invitation: { id: 'inv-2', email: 'replacement@example.test', expiresAt: future },
    users: [{ id: 'head-1', fullName: 'Current Head', email: 'head@example.test' }],
  });
  const status = await service.getHeadStatus(distributor('dist-1'), 'soc-1');
  assert.equal(status.status, 'Active');
  assert.equal(status.fullName, 'Current Head');
  assert.deepEqual(status.pendingReplacement, { invitationId: 'inv-2', email: 'replacement@example.test', expiresAt: future, expired: false });
});

test('Head status without a replacement reports pendingReplacement as null', async () => {
  const service = societiesService({ assignment: { id: 'as-1', userId: 'head-1' }, users: [{ id: 'head-1', fullName: 'Current Head' }] });
  const status = await service.getHeadStatus(distributor('dist-1'), 'soc-1');
  assert.equal(status.pendingReplacement, null);
});

test('Head status and history reject a Distributor outside the Society network', async () => {
  const service = societiesService({ assignment: { id: 'as-1', userId: 'head-1' } });
  await assert.rejects(service.getHeadStatus(distributor('dist-2'), 'soc-1'), ForbiddenException);
  await assert.rejects(service.getHeadHistory(distributor('dist-2'), 'soc-1'), ForbiddenException);
});

test('Head history resolves recorded actor names without exposing actor contact details', async () => {
  const service = societiesService({
    assignment: { id: 'as-1', userId: 'head-2' },
    appointments: [
      { id: 'ap-2', societyId: 'soc-1', userId: 'head-2', status: 'Active', appointedByUserId: 'actor-1', revokedByUserId: null },
      { id: 'ap-1', societyId: 'soc-1', userId: 'head-1', status: 'Revoked', appointedByUserId: 'actor-1', revokedByUserId: 'actor-2' },
    ],
    users: [
      { id: 'head-1', fullName: 'Former Head', email: 'former@example.test' },
      { id: 'head-2', fullName: 'Current Head', email: 'current@example.test' },
      { id: 'actor-1', fullName: 'Appointing Admin', email: 'actor1@example.test' },
      { id: 'actor-2', fullName: null, username: 'revoking-admin', email: 'actor2@example.test' },
    ],
  });
  const history = await service.getHeadHistory(distributor('dist-1'), 'soc-1');
  assert.equal(history.length, 2);
  assert.equal(history[0].appointedByName, 'Appointing Admin');
  assert.equal(history[0].revokedByName, null);
  assert.equal(history[1].revokedByName, 'revoking-admin');
  assert.ok(!JSON.stringify(history).includes('actor1@example.test'));
  assert.ok(!JSON.stringify(history).includes('actor2@example.test'));
});

function flatsService(memberships) {
  const qb = {};
  for (const m of ['where', 'andWhere', 'orderBy', 'addOrderBy']) qb[m] = () => qb;
  qb.getMany = async () => [{ id: 'flat-1', towerId: 'tower-1', floorNumber: 4, flatNumber: '401' }];
  const calls = [];
  return {
    calls,
    service: new FlatsService(
      { createQueryBuilder: () => qb },
      { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
      { findOne: async () => society },
      { count: async () => 0 },
      {},
      { find: async (options) => { calls.push(options); return memberships; } },
    ),
  };
}

test('Flat list exposes distinct approved relationship types alongside the unchanged resident count', async () => {
  const { service, calls } = flatsService([
    { id: 'm1', residentType: 'Owner' }, { id: 'm2', residentType: 'Owner' }, { id: 'm3', residentType: 'Tenant' },
  ]);
  const [flat] = await service.findAll(distributor('dist-1'), 'tower-1');
  assert.equal(flat.residentsCount, 3);
  assert.deepEqual(flat.residentTypes, ['Owner', 'Tenant']);
  assert.equal(calls[0].where.status, 'Approved');
  assert.equal(calls[0].where.emailVerified, true);
  assert.ok(!('userId' in calls[0].select), 'resident identities are not selected for the list');
});

test('Flat list rejects a Distributor outside the Society network', async () => {
  const { service } = flatsService([]);
  await assert.rejects(service.findAll(distributor('dist-2'), 'tower-1'), ForbiddenException);
});
