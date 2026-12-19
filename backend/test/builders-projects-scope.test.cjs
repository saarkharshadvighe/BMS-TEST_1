require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, BadRequestException } = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const { RolesGuard } = require('../dist/common/guards/roles.guard');
const { BuildersController } = require('../dist/builders/builders.controller');
const { ProjectsController } = require('../dist/projects/projects.controller');
const { BuildersService } = require('../dist/builders/builders.service');
const { ProjectsService } = require('../dist/projects/projects.service');
const { UsersService } = require('../dist/users/users.service');

const session = (role, portal, scope = {}) => ({
  userId: 'u', username: 'tester',
  activeAssignment: { id: 'a1', role, ...scope },
  workspace: { portal, assignmentId: 'a1', role },
  assignments: [{ id: 'a1', role, ...scope }],
});
const resident = session('viewer', 'residential', { societyId: 's1', flatId: 'f1' });
const societyHead = session('society_admin', 'society_head', { societyId: 's1' });
const distributor = session('distributor_admin', 'distributor', { distributorId: 'd1' });
const orgAdmin = session('organisation_admin', 'organisation', { organisationId: 'o1' });
const platform = session('super_admin', 'platform_admin');

function guardAllows(controller, user) {
  const guard = new RolesGuard(new Reflector());
  const ctx = {
    getHandler: () => controller.prototype.findAll,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
  try { return guard.canActivate(ctx); } catch (e) { if (e instanceof ForbiddenException) return false; throw e; }
}

function qb() {
  const calls = [];
  const q = {};
  for (const m of ['where', 'andWhere', 'orderBy', 'leftJoin', 'leftJoinAndSelect']) q[m] = (...a) => { calls.push([m, ...a]); return q; };
  q.getMany = async () => [];
  q.calls = calls;
  return q;
}
const audit = { log: async () => {} };

test('residents and society heads cannot reach builder or project endpoints', () => {
  for (const c of [BuildersController, ProjectsController]) {
    assert.equal(guardAllows(c, resident), false);
    assert.equal(guardAllows(c, societyHead), false);
    assert.equal(guardAllows(c, distributor), true);
    assert.equal(guardAllows(c, platform), true);
  }
});

test('builder list is constrained to the active distributor or organisation', async () => {
  const q1 = qb();
  await new BuildersService({ createQueryBuilder: () => q1 }, audit).findAll(distributor);
  assert.ok(q1.calls.some(([m, , p]) => m === 'andWhere' && p?.scopeDist === 'd1'));
  const q2 = qb();
  await new BuildersService({ createQueryBuilder: () => q2 }, audit).findAll(orgAdmin);
  assert.ok(q2.calls.some(([m, , p]) => m === 'andWhere' && p?.scopeOrg === 'o1'));
  const q3 = qb();
  await new BuildersService({ createQueryBuilder: () => q3 }, audit).findAll(platform);
  assert.ok(!q3.calls.some(([m, , p]) => m === 'andWhere' && (p?.scopeDist || p?.scopeOrg)));
});

test('selected organisation scope includes only its direct child network', async () => {
  const q = qb();
  await new BuildersService({ createQueryBuilder: () => q }, audit).findAll(distributor, undefined, 'o1');
  assert.ok(q.calls.some(([m, sql, params]) => m === 'andWhere' && String(sql).includes('parent_organisation_id') && params?.organisationId === 'o1'));
  const p = qb();
  await new ProjectsService({ createQueryBuilder: () => p }, audit).findAll(distributor, 'o1');
  assert.ok(p.calls.some(([m, sql, params]) => m === 'andWhere' && String(sql).includes('parent_organisation_id') && params?.organisationId === 'o1'));
});

test('distributor cannot create a builder in another network; own distributor is forced', async () => {
  const saved = [];
  const repo = { create: (x) => x, save: async (x) => { saved.push(x); return { id: 'b1', ...x }; } };
  const svc = new BuildersService(repo, audit, { findOne: async () => null });
  await assert.rejects(svc.create(distributor, { name: 'X', distributorId: 'd2' }), ForbiddenException);
  await svc.create(distributor, { name: 'Y', id: 'hacked', createdBy: 'evil' });
  assert.equal(saved[0].distributorId, 'd1');
  assert.notEqual(saved[0].id, 'hacked');
  assert.equal(saved[0].createdBy, 'tester');
});

test('sub-builder parent outside the network is rejected', async () => {
  const repo = { findOne: async () => ({ id: 'pb', distributorId: 'd2', organisationId: null }), count: async () => 0 };
  const svc = new BuildersService(repo, audit, {});
  await assert.rejects(svc.create(distributor, { name: 'Sub', parentBuilderId: 'pb', isSubBuilder: true }), ForbiddenException);
});

test('nested sub-builder parent is rejected even for an authorized network administrator', async () => {
  const repo = { findOne: async () => ({ id: 'sub', distributorId: 'd1', organisationId: null, parentBuilderId: 'lead' }), count: async () => 0 };
  const svc = new BuildersService(repo, audit, {});
  await assert.rejects(svc.create(distributor, { name: 'Nested', parentBuilderId: 'sub' }), BadRequestException);
});

test('project creation rejects a foreign organisation and requires an owner', async () => {
  const repo = { create: (x) => x, save: async (x) => ({ id: 'p1', ...x }) };
  const orgRepo = { findOne: async () => ({ id: 'o9', distributorId: 'd2' }) };
  const svc = new ProjectsService(repo, audit, orgRepo, { findOne: async () => null });
  await assert.rejects(svc.create(distributor, { name: 'P' }), /organisation or a builder/);
  await assert.rejects(svc.create(distributor, { name: 'P', organisationId: 'o9' }), ForbiddenException);
});

test('project list is scoped for a distributor', async () => {
  const q = qb();
  await new ProjectsService({ createQueryBuilder: () => q }, audit).findAll(distributor);
  assert.ok(q.calls.some(([m, , p]) => m === 'andWhere' && p?.scopeDist === 'd1'));
});

test('administrator directory can explicitly exclude resident assignments', async () => {
  const q = qb();
  await new UsersService({ createQueryBuilder: () => q }, {}, {}, {}, {}, {}, {}).findAll(distributor, undefined, undefined, undefined, true);
  assert.ok(q.calls.some(([m, sql, params]) => m === 'andWhere' && String(sql).includes('a.role <>') && params?.residentRole === 'viewer'));
});
