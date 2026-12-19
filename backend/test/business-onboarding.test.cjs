require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('./helpers/isolated-db.cjs').useIsolatedDatabase('business-onboarding');
const test = require('node:test');
const assert = require('node:assert/strict');
const { ValidationPipe } = require('@nestjs/common');
const { CreateBusinessWithAdminDto } = require('../dist/business-onboarding/dto/business-onboarding.dto');

test('CreateBusinessWithAdminDto rejects invalid email, 9-digit phone, and missing city', async () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  await assert.rejects(
    pipe.transform(
      {
        businessType: 'ORGANISATION',
        business: {
          name: 'Apex Infra',
          email: 'not-an-email',
          phone: '123456789',
          city: '',
          state: 'Maharashtra',
        },
        admin: {
          fullName: 'Asha Rao',
          email: 'asha@example.test',
          mobile: '9876543210',
        },
      },
      { type: 'body', metatype: CreateBusinessWithAdminDto },
    ),
  );
});

test('CreateBusinessWithAdminDto accepts valid Organisation payload', async () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const result = await pipe.transform(
    {
      businessType: 'ORGANISATION',
      business: {
        name: 'Apex Infra',
        email: 'info@apex.test',
        phone: '9876543210',
        city: 'Pune',
        state: 'Maharashtra',
      },
      admin: {
        fullName: 'Asha Rao',
        email: 'asha@apex.test',
        mobile: '9876543210',
        designation: 'Director',
      },
    },
    { type: 'body', metatype: CreateBusinessWithAdminDto },
  );
  assert.equal(result.businessType, 'ORGANISATION');
  assert.equal(result.business.name, 'Apex Infra');
});

const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { BusinessOnboardingService } = require('../dist/business-onboarding/business-onboarding.service');
const { DistributorApplicationsService } = require('../dist/distributor-applications/distributor-applications.service');
const { DataSource } = require('typeorm');
const { RoleName } = require('../dist/common/enums/role.enum');

test('BusinessOnboardingService integration: persistence, scope, limit, role derivation, email failure -> resend, duplicate', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const onboarding = app.get(BusinessOnboardingService);
    const invService = app.get(DistributorApplicationsService);
    const ds = app.get(DataSource);

    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    assert.ok(dist, 'Expected an enabled distributor in dev DB');

    const distUser = {
      userId: 'test-dist-user',
      username: 'test-dist',
      activeAssignment: {
        id: 'test-assign',
        role: RoleName.DISTRIBUTOR_ADMIN,
        distributorId: dist.id,
      },
    };

    // 1. Role derived from businessType & all fields persist
    const unique = Date.now();
    const created = await onboarding.createBusinessWithAdmin(distUser, {
      businessType: 'BUILDER',
      business: {
        name: `Test Builder ${unique}`,
        email: `builder-${unique}@test.local`,
        phone: '9876543210',
        city: 'Pune',
        state: 'Maharashtra',
        address: '123 Test St',
        gstin: '27AABCU9603R1ZM',
        rera: 'P52100000001',
      },
      admin: {
        fullName: 'Test Admin',
        email: `admin-${unique}@test.local`,
        mobile: '9123456789',
        designation: 'Director',
      },
    });
    assert.equal(created.invitation.role, RoleName.BUILDER_ADMIN);
    const savedBuilder = await ds.getRepository('Builder').findOne({ where: { id: created.business.id } });
    assert.equal(savedBuilder.email, `builder-${unique}@test.local`);
    assert.equal(savedBuilder.rera, 'P52100000001');

    // 2. Duplicate pending invitation rejected
    await assert.rejects(
      onboarding.inviteAdminToExistingBusiness(distUser, {
        businessType: 'BUILDER',
        businessId: created.business.id,
        fullName: 'Test Admin',
        email: `admin-${unique}@test.local`,
        mobile: '9123456789',
      }),
    );

    // 3. Resend works without creating a second business
    const resent = await invService.resendManagedInvitation(distUser, created.invitation.id);
    assert.ok(resent.id);
    const builderCount = await ds.getRepository('Builder').count({ where: { id: created.business.id } });
    assert.equal(builderCount, 1);

    // 4. Outside-scope create rejected
    await assert.rejects(
      onboarding.createBusinessWithAdmin(
        { userId: 'u2', username: 'u2', activeAssignment: { id: 'a2', role: RoleName.VIEWER } },
        {
          businessType: 'ORGANISATION',
          business: { name: 'X', email: 'x@test.local', phone: '9876543210', city: 'Pune', state: 'MH' },
          admin: { fullName: 'X', email: 'xa@test.local', mobile: '9876543210' },
        },
      ),
    );
  } finally {
    await app.close();
  }
});

test('BusinessOnboardingService: sub-organisation/sub-builder admin invites rejected; replace=true keeps old admin until activation', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const onboarding = app.get(BusinessOnboardingService);
    const ds = app.get(DataSource);
    const orgRepo = ds.getRepository('Organisation');
    const assignRepo = ds.getRepository('UserRoleAssignment');
    const userRepo = ds.getRepository('User');

    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    const unique = Date.now();
    const leadOrg = await orgRepo.save(orgRepo.create({
      distributorId: dist.id,
      parentOrganisationId: null,
      name: `Lead Org ${unique}`,
      isEnabled: true,
    }));
    const orgUser = {
      userId: 'test-org-user',
      username: 'test-org',
      activeAssignment: {
        id: 'test-org-assign',
        role: RoleName.ORGANISATION_ADMIN,
        distributorId: dist.id,
        organisationId: leadOrg.id,
      },
    };

    // Owner rule (2026-12-19): Sub-organisations have no login, so no
    // administrator invitation is ever created for them (the limit of 5 is
    // enforced on POST /organisations, see network-scope.test.cjs).
    for (const businessType of ['SUB_ORGANISATION', 'SUB_BUILDER']) {
      await assert.rejects(
        onboarding.createBusinessWithAdmin(orgUser, {
          businessType,
          business: { name: `Sub X ${unique}`, email: `subx-${unique}@test.local`, phone: '9876543210', city: 'Pune', state: 'MH' },
          admin: { fullName: 'Admin X', email: `subadminx-${unique}@test.local`, mobile: '9876543210' },
        }),
        /no login/,
      );
    }
    assert.equal(await orgRepo.count({ where: { parentOrganisationId: leadOrg.id } }), 0);

    const oldUser = await userRepo.save(userRepo.create({
      username: `old-${unique}`,
      email: `old-${unique}@test.local`,
      passwordHash: 'hash',
      fullName: 'Old Admin',
      isEnabled: true,
    }));
    const oldAssign = await assignRepo.save(assignRepo.create({
      userId: oldUser.id,
      role: RoleName.ORGANISATION_ADMIN,
      distributorId: dist.id,
      organisationId: leadOrg.id,
      isEnabled: true,
    }));

    const rep = await onboarding.inviteAdminToExistingBusiness(
      { userId: 'd', username: 'd', activeAssignment: { id: 'da', role: RoleName.DISTRIBUTOR_ADMIN, distributorId: dist.id } },
      { businessType: 'ORGANISATION', businessId: leadOrg.id, fullName: 'New Admin', email: `new-${unique}@test.local`, mobile: '9876543210', replace: true },
    );
    assert.ok(rep.invitation.id);
    const stillActive = await assignRepo.findOne({ where: { id: oldAssign.id } });
    assert.equal(stillActive.isEnabled, true);
  } finally {
    await app.close();
  }
});

test('activateInvitation revokes old admin assignment when replacement activates', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const onboarding = app.get(BusinessOnboardingService);
    const invService = app.get(DistributorApplicationsService);
    const ds = app.get(DataSource);
    const orgRepo = ds.getRepository('Organisation');
    const assignRepo = ds.getRepository('UserRoleAssignment');
    const userRepo = ds.getRepository('User');
    const invRepo = ds.getRepository('Invitation');
    const crypto = require('crypto');

    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    const unique = Date.now();
    const org = await orgRepo.save(orgRepo.create({
      distributorId: dist.id,
      parentOrganisationId: null,
      name: `Replace Org ${unique}`,
      isEnabled: true,
    }));

    const userA = await userRepo.save(userRepo.create({
      username: `adminA-${unique}`,
      email: `adminA-${unique}@test.local`,
      passwordHash: 'hash',
      fullName: 'Admin A',
      isEnabled: true,
    }));
    const assignA = await assignRepo.save(assignRepo.create({
      userId: userA.id,
      role: RoleName.ORGANISATION_ADMIN,
      distributorId: dist.id,
      organisationId: org.id,
      isEnabled: true,
    }));

    const distUser = {
      userId: 'd',
      username: 'd',
      activeAssignment: { id: 'da', role: RoleName.DISTRIBUTOR_ADMIN, distributorId: dist.id },
    };
    const rep = await onboarding.inviteAdminToExistingBusiness(distUser, {
      businessType: 'ORGANISATION',
      businessId: org.id,
      fullName: 'Admin B',
      email: `adminB-${unique}@test.local`,
      mobile: '9876543210',
      replace: true,
    });

    const rawToken = `tok-${unique}`;
    await invRepo.update(rep.invitation.id, {
      tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'),
    });

    await invService.activateInvitation(rawToken, 'Str0ng!Passw0rd-2026');

    const afterA = await assignRepo.findOne({ where: { id: assignA.id } });
    assert.equal(afterA.isEnabled, false);
    const userB = await userRepo.findOne({ where: { email: `adminb-${unique}@test.local` } });
    const afterB = await assignRepo.findOne({ where: { userId: userB.id, organisationId: org.id } });
    assert.equal(afterB.isEnabled, true);
  } finally {
    await app.close();
  }
});

test('activateInvitation does NOT revoke old admin when isReplacement is false', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const onboarding = app.get(BusinessOnboardingService);
    const invService = app.get(DistributorApplicationsService);
    const ds = app.get(DataSource);
    const orgRepo = ds.getRepository('Organisation');
    const assignRepo = ds.getRepository('UserRoleAssignment');
    const userRepo = ds.getRepository('User');
    const invRepo = ds.getRepository('Invitation');
    const crypto = require('crypto');

    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    const unique = Date.now();
    const org = await orgRepo.save(orgRepo.create({
      distributorId: dist.id,
      parentOrganisationId: null,
      name: `Normal Org ${unique}`,
      isEnabled: true,
    }));

    const userA = await userRepo.save(userRepo.create({
      username: `normA-${unique}`,
      email: `norma-${unique}@test.local`,
      passwordHash: 'hash',
      fullName: 'Normal Admin A',
      isEnabled: true,
    }));
    const assignA = await assignRepo.save(assignRepo.create({
      userId: userA.id,
      role: RoleName.ORGANISATION_ADMIN,
      distributorId: dist.id,
      organisationId: org.id,
      isEnabled: true,
    }));

    const rawToken = `norm-tok-${unique}`;
    await invRepo.save(invRepo.create({
      email: `normb-${unique}@test.local`,
      companyName: org.name,
      role: RoleName.ORGANISATION_ADMIN,
      distributorId: dist.id,
      organisationId: org.id,
      tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'),
      status: 'Pending',
      isReplacement: false,
      expiresAt: new Date(Date.now() + 60000),
    }));

    await invService.activateInvitation(rawToken, 'Str0ng!Passw0rd-2026');
    const afterA = await assignRepo.findOne({ where: { id: assignA.id } });
    assert.equal(afterA.isEnabled, true);
  } finally {
    await app.close();
  }
});
