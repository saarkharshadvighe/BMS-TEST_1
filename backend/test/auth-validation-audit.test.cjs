require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { DataSource } = require('typeorm');
const { Test } = require('@nestjs/testing');
const { JwtService } = require('@nestjs/jwt');

const { AuthController } = require('../dist/auth/auth.controller');
const { AuthService } = require('../dist/auth/auth.service');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { PasswordResetToken } = require('../dist/auth/entities/password-reset-token.entity');
const { UsersController } = require('../dist/users/users.controller');
const { UsersService } = require('../dist/users/users.service');
const { ResidentialController } = require('../dist/residential/residential.controller');
const { ResidentialService } = require('../dist/residential/residential.service');
const {
  DistributorApplicationsController,
} = require('../dist/distributor-applications/distributor-applications.controller');
const {
  DistributorApplicationsService,
} = require('../dist/distributor-applications/distributor-applications.service');
const { PublicSocietyOpsController, SocietyOpsController } = require('../dist/society-ops/society-ops.controller');
const { SocietyOpsService } = require('../dist/society-ops/society-ops.service');

const { User } = require('../dist/users/entities/user.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { DistributorApplication } = require('../dist/distributor-applications/entities/distributor-application.entity');
const { Invitation } = require('../dist/distributor-applications/entities/invitation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Builder } = require('../dist/builders/entities/builder.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Flat } = require('../dist/flats/entities/flat.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { StaffMember } = require('../dist/society-ops/entities/staff-member.entity');
const { SocietyProblem } = require('../dist/society-ops/entities/society-problem.entity');
const { ChatMessage } = require('../dist/society-ops/entities/chat-message.entity');
const { ResidentRegistration } = require('../dist/society-ops/entities/resident-registration.entity');
const {
  AddUserTokenVersionAndResetTokens1700000000010,
} = require('../dist/database/migrations/1700000000010-AddUserTokenVersionAndResetTokens');

test('ISS-01..ISS-14: DTO validation, mass assignment, approval flow, normalization, rate limit, tokenVersion, reset', async (t) => {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      User,
      UserRoleAssignment,
      PasswordResetToken,
      ResidentMembership,
      DistributorApplication,
      Invitation,
      Distributor,
      Organisation,
      Builder,
      Society,
      Tower,
      Flat,
      Device,
      StaffMember,
      SocietyProblem,
      ChatMessage,
      ResidentRegistration,
    ],
  });
  await ds.initialize();
  t.after(async () => ds.destroy());

  const auditStub = { log: async () => {} };
  const mailStub = { sendDistributorApprovalEmail: async () => ({ sent: true }) };
  const busStub = { publish: () => {} };
  const commStub = {};
  const jwtService = new JwtService({ secret: 'isolated-audit-secret', signOptions: { expiresIn: '1h' } });

  const authService = new AuthService(
    ds.getRepository(User),
    jwtService,
    auditStub,
    ds.getRepository(ResidentMembership),
    ds.getRepository(PasswordResetToken),
    ds,
  );
  const usersService = new UsersService(
    ds.getRepository(User),
    ds.getRepository(UserRoleAssignment),
    auditStub,
    ds,
  );
  const residentialService = new ResidentialService(
    ds.getRepository(ResidentMembership),
    ds.getRepository(Society),
    ds.getRepository(Tower),
    ds.getRepository(Flat),
    ds.getRepository(User),
    ds,
    auditStub,
  );
  const distAppService = new DistributorApplicationsService(
    ds.getRepository(DistributorApplication),
    ds.getRepository(Invitation),
    ds,
    auditStub,
    mailStub,
  );
  const socOpsService = new SocietyOpsService(
    ds.getRepository(StaffMember),
    ds.getRepository(SocietyProblem),
    ds.getRepository(ChatMessage),
    ds.getRepository(ResidentRegistration),
    ds.getRepository(Society),
    ds.getRepository(Tower),
    ds.getRepository(Flat),
    ds.getRepository(Device),
    ds.getRepository(User),
    ds.getRepository(UserRoleAssignment),
    ds,
    commStub,
  );

  // Seed Super Admin, Society, Tower, Flat
  const adminPassword = 'AdminStrongPassword#2026';
  const adminUser = await ds.getRepository(User).save(
    ds.getRepository(User).create({
      username: 'superadmin',
      email: 'admin@saark.in',
      fullName: 'SAARK Super Admin',
      passwordHash: await bcrypt.hash(adminPassword, 4),
      isEnabled: true,
      tokenVersion: 1,
    }),
  );
  const adminAssign = await ds.getRepository(UserRoleAssignment).save(
    ds.getRepository(UserRoleAssignment).create({
      userId: adminUser.id,
      role: 'super_admin',
      isEnabled: true,
    }),
  );

  const dist = await ds.getRepository(Distributor).save(
    ds.getRepository(Distributor).create({
      name: 'Test Distributor',
      ownerName: 'Test Owner',
      code: 'DIST-01',
      isEnabled: true,
    }),
  );
  const org = await ds.getRepository(Organisation).save(
    ds.getRepository(Organisation).create({
      distributorId: dist.id,
      name: 'Test Org',
      isEnabled: true,
    }),
  );
  const society = await ds.getRepository(Society).save(
    ds.getRepository(Society).create({
      distributorId: dist.id,
      organisationId: org.id,
      name: 'Tamarind Park',
      societyCode: 'TP-001',
      city: 'Pune',
      isEnabled: true,
    }),
  );
  const tower = await ds.getRepository(Tower).save(
    ds.getRepository(Tower).create({
      societyId: society.id,
      name: 'Tower A',
      isEnabled: true,
    }),
  );
  const flat = await ds.getRepository(Flat).save(
    ds.getRepository(Flat).create({
      towerId: tower.id,
      floorNumber: 1,
      flatNumber: '101',
      flatType: 'Residential',
      isEnabled: true,
    }),
  );

  const module = await Test.createTestingModule({
    controllers: [
      AuthController,
      UsersController,
      ResidentialController,
      DistributorApplicationsController,
      PublicSocietyOpsController,
      SocietyOpsController,
    ],
    providers: [
      { provide: AuthService, useValue: authService },
      { provide: UsersService, useValue: usersService },
      { provide: ResidentialService, useValue: residentialService },
      { provide: DistributorApplicationsService, useValue: distAppService },
      { provide: SocietyOpsService, useValue: socOpsService },
    ],
  }).compile();

  const app = module.createNestApplication();
  await app.listen(0, '127.0.0.1');
  t.after(async () => app.close());
  const baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;

  const post = async (path, body, token) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  // 1. ISS-01 & ISS-03: Distributor application rejects extra fields / invalid email / invalid mobile
  const badDist = await post('/distributor-applications', {
    companyName: 'Acme Corp',
    contactName: 'Ravi Kumar',
    contactEmail: 'not-an-email',
    contactMobile: '9876543210',
    operatingRegion: 'Maharashtra',
    status: 'Approved', // extra whitelisted/non-whitelisted field
  });
  assert.equal(badDist.status, 400, 'Non-whitelisted field must be rejected');

  const badDistMobile = await post('/distributor-applications', {
    companyName: 'Acme Corp',
    contactName: 'Ravi Kumar',
    contactEmail: 'ravi@acme.in',
    contactMobile: '12345',
    operatingRegion: 'Maharashtra',
  });
  assert.equal(badDistMobile.status, 400, 'Invalid 5-digit mobile must be rejected');

  const goodDist = await post('/distributor-applications', {
    companyName: 'Acme Corp',
    contactName: 'Ravi Kumar',
    contactEmail: '  Ravi.Kumar+dist@Acme.IN  ',
    contactMobile: '+91 98765-43210',
    operatingRegion: 'Maharashtra',
    pinCode: '411001',
  });
  assert.equal(goodDist.status, 201);
  assert.equal(goodDist.body.status, 'Submitted');
  assert.equal(goodDist.body.contactEmail, 'ravi.kumar+dist@acme.in');
  assert.equal(goodDist.body.contactMobile, '+919876543210');

  // 2. ISS-02: Residential registration does NOT auto-approve or create UserRoleAssignment
  const resBadPass = await post('/residential/register', {
    societyId: society.id,
    towerId: tower.id,
    flatId: flat.id,
    fullName: 'Sneha Joshi',
    email: 'sneha@example.com',
    mobile: '9876543211',
    password: 'password123',
  });
  assert.equal(resBadPass.status, 400, 'Common password must be rejected');

  const resGood = await post('/residential/register', {
    societyId: society.id,
    towerId: tower.id,
    flatId: flat.id,
    fullName: 'Sneha Joshi',
    email: '  Sneha.Joshi@Example.COM ',
    mobile: '09876543211',
    password: 'SnehaStrongPassphrase!2026',
    confirmPassword: 'SnehaStrongPassphrase!2026',
  });
  assert.equal(resGood.status, 201);
  assert.equal(resGood.body.status, 'Pending Approval');
  assert.equal(resGood.body.readyToLogin, false);

  // Unapproved resident cannot log in
  const unapprovedLogin = await post('/auth/login', {
    usernameOrEmail: 'sneha.joshi@example.com',
    password: 'SnehaStrongPassphrase!2026',
    portal: 'residential',
  });
  assert.equal(unapprovedLogin.status, 401, 'Unapproved resident must not log in');

  // Approve membership via service as Super Admin:
  // First verify Society Head / Admin CANNOT bypass email ownership verification
  const adminAuthUser = {
    userId: adminUser.id,
    username: adminUser.username,
    email: adminUser.email,
    fullName: adminUser.fullName,
    workspace: { portal: 'platform_admin', assignmentId: adminAssign.id, role: 'super_admin' },
    activeAssignment: { id: adminAssign.id, role: 'super_admin' },
    assignments: [{ id: adminAssign.id, role: 'super_admin' }],
  };
  await assert.rejects(
    () => residentialService.approveMembership(adminAuthUser, resGood.body.membershipId),
    /verified email/i,
    'Society Head / Admin must not bypass email ownership verification',
  );

  // Mark emailVerified = true (simulating completed email ownership verification), then test approval + duplicate-approval guard
  await ds.getRepository(ResidentMembership).update(
    { id: resGood.body.membershipId },
    { emailVerified: true },
  );
  await residentialService.approveMembership(adminAuthUser, resGood.body.membershipId);
  await assert.rejects(
    () => residentialService.approveMembership(adminAuthUser, resGood.body.membershipId),
    /Pending Approval|awaiting/i,
    'Second approval must be rejected without creating duplicate role assignments',
  );
  const assignCount = await ds.getRepository(UserRoleAssignment).count({
    where: { userId: (await ds.getRepository(User).findOne({ where: { email: 'sneha.joshi@example.com' } })).id },
  });
  assert.equal(assignCount, 1, 'Duplicate approval must not create duplicate role assignments');

  const approvedLogin = await post('/auth/login', {
    usernameOrEmail: '  SNEHA.JOSHI@example.com ',
    password: 'SnehaStrongPassphrase!2026',
    portal: 'residential',
  });
  assert.equal(approvedLogin.status, 201, 'Approved resident login with uppercase email succeeds');

  // 3. Password reset & tokenVersion revocation
  let capturedReset = null;
  authService.setPasswordResetDeliveryAdapter(async (payload) => {
    capturedReset = payload;
  });
  const forgotRes = await post('/auth/forgot-password', {
    emailOrUsername: 'sneha.joshi@example.com',
  });
  assert.equal(forgotRes.status, 201);
  assert.ok(capturedReset && capturedReset.resetToken);

  const oldToken = approvedLogin.body.accessToken;
  const strategy = new JwtStrategy(ds.getRepository(User), ds.getRepository(ResidentMembership));
  const decodedOld = jwtService.decode(oldToken);
  const validBeforeReset = await strategy.validate(decodedOld);
  assert.equal(validBeforeReset.userId, decodedOld.sub);

  const resetRes = await post('/auth/reset-password', {
    token: capturedReset.resetToken,
    newPassword: 'SnehaNewStrongPassphrase#99',
    confirmPassword: 'SnehaNewStrongPassphrase#99',
  });
  assert.equal(resetRes.status, 201);

  await assert.rejects(
    () => strategy.validate(decodedOld),
    /revoked/i,
    'Old JWT must be rejected after password reset increments tokenVersion',
  );

  // 4. Rate limiting (5 failed attempts -> 429 on 6th)
  for (let i = 0; i < 5; i++) {
    const fail = await post('/auth/login', {
      usernameOrEmail: 'superadmin',
      password: 'WrongPassword123!',
      portal: 'platform_admin',
    });
    assert.equal(fail.status, 401);
  }
  const locked = await post('/auth/login', {
    usernameOrEmail: 'superadmin',
    password: adminPassword,
    portal: 'platform_admin',
  });
  assert.equal(locked.status, 429, '6th attempt must be rate-limited with 429');
});

test('Migration 1700000000010 up and down on isolated SQLite', async (t) => {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
  });
  await ds.initialize();
  t.after(async () => ds.destroy());

  await ds.query('CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT)');
  const qr = ds.createQueryRunner();
  const migration = new AddUserTokenVersionAndResetTokens1700000000010();
  await migration.up(qr);

  const colsUp = await ds.query('PRAGMA table_info(users)');
  assert.ok(colsUp.some((c) => c.name === 'token_version'), 'token_version column added');
  const tablesUp = await ds.query("SELECT name FROM sqlite_master WHERE type='table' AND name='password_reset_tokens'");
  assert.equal(tablesUp.length, 1, 'password_reset_tokens table created');

  await migration.down(qr);
  const tablesDown = await ds.query("SELECT name FROM sqlite_master WHERE type='table' AND name='password_reset_tokens'");
  assert.equal(tablesDown.length, 0, 'password_reset_tokens table dropped on down');
});
