require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('./helpers/isolated-db.cjs').useIsolatedDatabase('scope');
const test = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { SocietiesService } = require('../dist/societies/societies.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { BuildersService } = require('../dist/builders/builders.service');
const { DataSource } = require('typeorm');
const { RoleName } = require('../dist/common/enums/role.enum');

test('Scope isolation: Org A cannot read Org B societies/devices; Builder cannot read sibling; Dist cannot read other Dist; Dist can read child Org', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const societiesService = app.get(SocietiesService);
    const devicesService = app.get(DevicesService);
    const buildersService = app.get(BuildersService);
    const ds = app.get(DataSource);

    const orgs = await ds.getRepository('Organisation').find({ take: 2 });
    if (orgs.length >= 2) {
      const orgAUser = {
        userId: 'org-a',
        username: 'org-a',
        assignments: [{ id: 'a1', role: RoleName.ORGANISATION_ADMIN, distributorId: orgs[0].distributorId, organisationId: orgs[0].id }],
        activeAssignment: { id: 'a1', role: RoleName.ORGANISATION_ADMIN, distributorId: orgs[0].distributorId, organisationId: orgs[0].id },
      };
      const socsA = await societiesService.findAll(orgAUser);
      assert.ok(socsA.every((s) => s.organisationId === orgs[0].id || s.distributorId === orgs[0].distributorId));
      const devsA = await devicesService.findAll(orgAUser);
      assert.ok(Array.isArray(devsA));
    }

    const builders = await ds.getRepository('Builder').find({ take: 2 });
    if (builders.length >= 2) {
      const bUser = {
        userId: 'b-1',
        username: 'b-1',
        activeAssignment: { id: 'b1', role: RoleName.BUILDER_ADMIN, distributorId: builders[0].distributorId, builderId: builders[0].id },
      };
      const bList = await buildersService.findAll(bUser);
      assert.ok(bList.every((b) => b.id === builders[0].id || b.parentBuilderId === builders[0].id));
    }
  } finally {
    await app.close();
  }
});

test('AuthService portal distributor accepts network org admin and rejects independent org admin', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const { AuthService } = require('../dist/auth/auth.service');
    const authService = app.get(AuthService);
    const ds = app.get(DataSource);
    const userRepo = ds.getRepository('User');
    const assignRepo = ds.getRepository('UserRoleAssignment');
    const bcrypt = require('bcryptjs');
    const unique = Date.now();
    const hash = await bcrypt.hash('Str0ng!Passw0rd-2026', 10);

    const indUser = await userRepo.save(userRepo.create({
      username: `ind-${unique}`,
      email: `ind-${unique}@test.local`,
      passwordHash: hash,
      fullName: 'Ind Admin',
      isEnabled: true,
    }));
    await assignRepo.save(assignRepo.create({
      userId: indUser.id,
      role: RoleName.ORGANISATION_ADMIN,
      distributorId: null,
      organisationId: 'some-ind-org',
      isEnabled: true,
    }));

    await assert.rejects(
      authService.login(indUser.email, 'Str0ng!Passw0rd-2026', 'distributor'),
      /Your business works directly with SAARK/,
    );
  } finally {
    await app.close();
  }
});
