require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, ConflictException } = require('@nestjs/common');
const { DevicesService } = require('../dist/devices/devices.service');
const { ResidentialService } = require('../dist/residential/residential.service');
const { ComplaintsService } = require('../dist/complaints/complaints.service');
const { FlatsService } = require('../dist/flats/flats.service');

const societyHead = {
  userId: 'head-1', username: 'head',
  activeAssignment: { id: 'a-head', role: 'society_admin', societyId: 'soc-1' },
  workspace: { portal: 'society_head', assignmentId: 'a-head', societyId: 'soc-1' },
  assignments: [{ id: 'a-head', role: 'society_admin', societyId: 'soc-1' }],
};

const resident = {
  userId: 'resident-1', username: 'resident',
  activeAssignment: {
    id: 'a-resident', role: 'viewer', societyId: 'soc-1', towerId: 'tower-1', flatId: 'flat-1',
  },
  workspace: { portal: 'residential', assignmentId: 'a-resident', societyId: 'soc-1', flatId: 'flat-1' },
  assignments: [{ id: 'a-resident', role: 'viewer', societyId: 'soc-1', towerId: 'tower-1', flatId: 'flat-1' }],
};

function queryBuilder() {
  const calls = [];
  const qb = {};
  for (const method of ['where', 'andWhere', 'orderBy', 'take', 'innerJoin']) {
    qb[method] = (...args) => { calls.push([method, ...args]); return qb; };
  }
  qb.getMany = async () => [];
  qb.calls = calls;
  return qb;
}

// 2026-12-19: residents see their own society's tanks/equipment read-only (society-wide water view,
// merged from saark-bms-production-ready). They must never see another society's devices.
test('Residential device listing is restricted to the resident society', async () => {
  const qb = queryBuilder();
  const service = new DevicesService({ createQueryBuilder: () => qb }, {}, {}, {}, {}, {}, {});
  await service.findAll(resident);
  assert.ok(qb.calls.some(([, clause]) => clause === 's.id = :viewerSocietyId'));
  assert.ok(qb.calls.some((call) => JSON.stringify(call).includes('soc-1')));
});

test('Residential device detail rejects a device in another society', async () => {
  const service = new DevicesService(
    { findOne: async () => ({ id: 'device-9', towerId: 'tower-9', flatId: null }) },
    { findOne: async () => ({ id: 'tower-9', societyId: 'soc-2' }) },
    { findOne: async () => ({ id: 'soc-2', organisationId: null, distributorId: null }) },
    { findOne: async () => null }, {}, {}, {},
  );
  await assert.rejects(service.findOne(resident, 'device-9'), ForbiddenException);
});

test('Residential device detail allows shared equipment in the resident society', async () => {
  const service = new DevicesService(
    { findOne: async () => ({ id: 'device-2', towerId: 'tower-1', flatId: 'flat-2' }) },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: null }) },
    { findOne: async () => null }, {}, {}, {},
  );
  const dev = await service.findOne(resident, 'device-2');
  assert.equal(dev.id, 'device-2');
});

test('Society Head cannot approve a membership from another society or a non-pending state', async () => {
  const foreign = {
    id: 'mem-2', societyId: 'soc-2', towerId: 'tower-2', flatId: 'flat-2',
    floorNumber: 1, flatNumber: '101', status: 'Pending Approval', emailVerified: true,
  };
  const approved = { ...foreign, id: 'mem-3', societyId: 'soc-1', status: 'Approved' };
  const service = new ResidentialService({}, {}, {}, {}, {}, {
    transaction: async (work) => work({
      findOne: async (entity, options) => {
        if (entity.name === 'ResidentMembership') return options.where.id === 'mem-3' ? approved : foreign;
        if (entity.name === 'Tower') return { id: options.where.id, societyId: options.where.societyId };
        if (entity.name === 'Flat') return { id: options.where.id, towerId: options.where.towerId, floorNumber: 1, flatNumber: '101' };
        if (entity.name === 'Society') return { id: 'soc-2', organisationId: null, distributorId: null };
      },
    }),
  }, {});
  await assert.rejects(service.approveMembership(societyHead, 'mem-2'), ForbiddenException);
  await assert.rejects(service.approveMembership(societyHead, 'mem-3'), ConflictException);
});

test('Residential complaint creation derives property scope from the approved membership', async () => {
  let created;
  const service = new ComplaintsService(
    { create: (value) => (created = value), save: async (value) => ({ id: 'complaint-1', ...value }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: null }) },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
    { findOne: async () => ({ id: 'flat-1', towerId: 'tower-1' }) },
    { findOne: async () => ({ status: 'Approved', emailVerified: true }) },
    { log: async () => ({}) },
  );
  await service.create(resident, {
    // 2026-12-21 resident module: residents give a title and one of the resident categories.
    title: 'Low pressure', category: 'Water Supply', description: 'Low pressure', societyId: 'soc-foreign',
    towerId: 'tower-foreign', flatId: 'flat-foreign',
  });
  assert.deepEqual(
    { societyId: created.societyId, towerId: created.towerId, flatId: created.flatId, residentId: created.residentId },
    { societyId: 'soc-1', towerId: 'tower-1', flatId: 'flat-1', residentId: 'resident-1' },
  );
});

test('Flat bulk generation preserves existing flats and avoids duplicate records', async () => {
  const created = [];
  const service = new FlatsService(
    {
      findOne: async ({ where }) => where.flatNumber === '101' ? { id: 'existing-101', towerId: 'tower-1', flatNumber: '101' } : null,
      create: (value) => value,
      save: async (value) => { created.push(value); return value; },
    },
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: null, distributorId: null }) },
    {}, {}, {}, {},
  );

  const result = await service.bulkGenerate(societyHead, { towerId: 'tower-1', floors: 1, flatsPerFloor: 2 });
  assert.equal(result.createdCount, 1);
  assert.deepEqual(created.map((flat) => flat.flatNumber), ['102']);
});
