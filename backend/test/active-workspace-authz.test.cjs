require('./helpers/test-env.cjs');
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { UnauthorizedException, ForbiddenException } = require('@nestjs/common');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { RolesGuard } = require('../dist/common/guards/roles.guard');
const { ScopeHelper } = require('../dist/common/helpers/scope.helper');

test('request authorization is reduced to the server-validated active workspace', async () => {
  const user = {
    id: 'multi-role-user', username: 'tester', email: 'tester@example.invalid',
    fullName: 'Tester', isEnabled: true,
    assignments: [
      { id: 'platform', role: 'super_admin', isEnabled: true, deletedAt: null },
      { id: 'distributor', role: 'distributor_admin', distributorId: 'dist-1', isEnabled: true, deletedAt: null },
      { id: 'society', role: 'society_admin', societyId: 'soc-1', isEnabled: true, deletedAt: null },
      { id: 'residential', role: 'viewer', societyId: 'soc-1', towerId: 'tower-1', flatId: 'flat-1', isEnabled: true, deletedAt: null },
      { id: 'disabled', role: 'distributor_admin', distributorId: 'dist-2', isEnabled: false, deletedAt: null },
    ],
  };
  let membershipIsValid = true;
  const strategy = new JwtStrategy(
    { findOne: async () => user },
    { findOne: async ({ where }) => membershipIsValid &&
        where.userId === user.id && where.societyId === 'soc-1' &&
        where.flatId === 'flat-1' && where.status === 'Approved' &&
        where.emailVerified === true ? { id: 'membership' } : null },
  );
  const authorize = (portal, assignmentId, extras = {}) => strategy.validate({
    sub: user.id,
    workspace: { portal, assignmentId, role: 'client-forged-role', distributorId: 'client-forged-scope', ...extras },
  });
  const guardAllows = (authUser, roles) => new RolesGuard({
    getAllAndOverride: () => roles,
  }).canActivate({
    getHandler: () => ({}), getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user: authUser }) }),
  });

  const platform = await authorize('platform_admin', 'platform');
  assert.equal(ScopeHelper.isSuperAdmin(platform), true);
  assert.equal(ScopeHelper.assertSocietyAccess(platform, 'arbitrary-society'), undefined);
  assert.equal(guardAllows(platform, ['society_admin']), true);
  assert.deepEqual(platform.assignments.map((a) => a.id), ['platform']);

  const distributor = await authorize('distributor', 'distributor', {
    distributorId: 'client-forged-scope',
  });
  assert.equal(ScopeHelper.isSuperAdmin(distributor), false);
  assert.equal(distributor.workspace.distributorId, 'dist-1');
  assert.equal(guardAllows(distributor, ['distributor_admin', 'super_admin']), true);
  assert.throws(() => guardAllows(distributor, ['super_admin']), ForbiddenException);
  assert.equal(ScopeHelper.assertSocietyAccess(distributor, 'child-society', undefined, 'dist-1'), undefined);
  assert.throws(() => ScopeHelper.assertSocietyAccess(distributor, 'other-society', undefined, 'dist-2'), ForbiddenException);

  const society = await authorize('society_head', 'society');
  assert.equal(ScopeHelper.isSuperAdmin(society), false);
  assert.equal(guardAllows(society, ['society_admin', 'super_admin']), true);
  assert.throws(() => guardAllows(society, ['super_admin']), ForbiddenException);
  assert.equal(ScopeHelper.assertSocietyAccess(society, 'soc-1'), undefined);
  assert.throws(() => ScopeHelper.assertSocietyAccess(society, 'other-society'), ForbiddenException);

  const resident = await authorize('residential', 'residential');
  assert.equal(ScopeHelper.isSuperAdmin(resident), false);
  assert.equal(guardAllows(resident, ['viewer']), true);
  assert.throws(() => guardAllows(resident, ['super_admin', 'society_admin']), ForbiddenException);
  assert.throws(() => ScopeHelper.assertDistributorAccess(resident, 'dist-1'), ForbiddenException);

  await assert.rejects(authorize('distributor', 'platform'), UnauthorizedException);
  await assert.rejects(authorize('distributor', 'missing-assignment'), UnauthorizedException);
  await assert.rejects(authorize('distributor', 'disabled'), UnauthorizedException);
  await assert.rejects(authorize('platform_admin', 'platform', { portal: 'distributor' }), UnauthorizedException);
  await assert.rejects(strategy.validate({ sub: user.id }), UnauthorizedException);
  membershipIsValid = false;
  await assert.rejects(authorize('residential', 'residential'), UnauthorizedException);
});
