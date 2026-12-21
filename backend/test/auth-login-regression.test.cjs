// Isolated HTTP regression: real login controller, validation pipe and service;
// in-memory repositories keep the development database untouched.
require('reflect-metadata');
// This suite sends many logins in quick succession; the per-IP rate limit is not under test.
process.env.AUTH_RATE_LIMIT_MAX = '0';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { AuthController } = require('../dist/auth/auth.controller');
const { AuthService } = require('../dist/auth/auth.service');
const { PasswordResetService } = require('../dist/auth/password-reset.service');

test('portal login validates optional selection and eligible assignments', async (t) => {
  const password = 'isolated-test-password';
  const user = {
    id: 'user-1', username: 'isolated-user', email: 'isolated@example.invalid',
    fullName: 'Isolated User', isEnabled: true,
    passwordHash: await bcrypt.hash(password, 4),
    assignments: [
      { id: 'admin', role: 'super_admin', isEnabled: true },
      { id: 'dist', role: 'distributor_admin', distributorId: 'd1', isEnabled: true },
      { id: 'soc1', role: 'society_admin', societyId: 's1', isEnabled: true },
      { id: 'res1', role: 'viewer', societyId: 's1', towerId: 't1', flatId: 'f1', isEnabled: true },
    ],
  };
  let approved = [{ societyId: 's1', flatId: 'f1' }];
  let latest = null;
  const query = { leftJoinAndSelect() { return this; }, where() { return this; },
    andWhere() { return this; }, async getOne() { return user; } };
  const service = new AuthService(
    { createQueryBuilder: () => query },
    { sign: () => 'isolated-test-token' },
    { log: async () => {} },
    { find: async () => approved, findOne: async () => latest },
  );
  const module = await Test.createTestingModule({
    controllers: [AuthController], providers: [{ provide: AuthService, useValue: service }, { provide: PasswordResetService, useValue: {} }],
  }).compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  t.after(async () => app.close());
  const address = app.getHttpServer().address();
  const login = async (body) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usernameOrEmail: user.username, password, ...body }),
    });
    return { status: response.status, body: await response.json() };
  };

  for (const [portal, assignment] of [
    ['platform_admin', 'admin'], ['distributor', 'dist'],
    ['society_head', 'soc1'], ['residential', 'res1'],
  ]) {
    const result = await login({ portal });
    assert.equal(result.status, 201, `${portal} initial login`);
    assert.equal(result.body.user.workspace.assignmentId, assignment);
  }

  for (const invalid of [42, null, '']) {
    const result = await login({ portal: 'distributor', assignmentId: invalid });
    assert.equal(result.status, 400, 'invalid provided assignment ID must be rejected');
  }
  user.assignments.push({ id: 'soc2', role: 'society_admin', societyId: 's2', isEnabled: true });
  const multiple = await login({ portal: 'society_head' });
  assert.equal(multiple.status, 409);
  assert.deepEqual(multiple.body.eligibleAssignments.map((a) => a.id), ['soc1', 'soc2']);
  const selected = await login({ portal: 'society_head', assignmentId: 'soc2' });
  assert.equal(selected.status, 201);
  assert.equal(selected.body.user.workspace.societyId, 's2');
  const forged = await login({ portal: 'society_head', assignmentId: 'someone-elses-assignment' });
  assert.notEqual(forged.status, 201);
  const wrongRole = await login({ portal: 'society_head', assignmentId: 'dist' });
  assert.notEqual(wrongRole.status, 201);
  const previousAssignments = user.assignments;
  user.assignments = [];
  const unassigned = await login({ portal: 'distributor' });
  assert.equal(unassigned.status, 401);
  user.assignments = previousAssignments;
  approved = [];
  latest = { status: 'Pending Approval' };
  const pending = await login({ portal: 'residential' });
  assert.equal(pending.status, 401);
  assert.match(pending.body.message, /pending Society Head approval/);
  latest = { status: 'Rejected' };
  const rejected = await login({ portal: 'residential' });
  assert.equal(rejected.status, 401);
  assert.match(rejected.body.message, /membership was rejected/);
});
