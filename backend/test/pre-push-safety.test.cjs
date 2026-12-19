require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
// Pre-push safety: Society codes work immediately after creation, the backend
// has no fallback secrets or default passwords, and seeding the first Super
// Admin is refused without DEV_SUPERADMIN_PASSWORD.
require('./helpers/isolated-db.cjs').useIsolatedDatabase('pre-push-safety');

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('../dist/app.module');
const { SeedService } = require('../dist/database/seed.service');
const env = require('../dist/common/config/required-env');

const RUN = `safety-${Date.now()}`;
const id = (name) => `${RUN}-${name}`;
// Generated per run; never a fixed credential.
const PASSWORD = crypto.randomBytes(12).toString('hex');
let app;
let baseUrl;

async function http(method, route, token, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = null;
  try { payload = await res.json(); } catch { /* empty body */ }
  return { status: res.status, payload };
}

function withEnv(values, fn) {
  const saved = {};
  for (const k of Object.keys(values)) saved[k] = process.env[k];
  try {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

test.before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

test.after(async () => { if (app) await app.close(); });

test('a newly created Society has a code that resident lookup accepts immediately (no restart)', async () => {
  const ds = app.get(DataSource);
  const save = (entity, values) => ds.getRepository(entity).save(ds.getRepository(entity).create(values));
  await save('Distributor', { id: id('dist'), name: `${RUN} Distributor`, ownerName: 'Safety Owner', isEnabled: true, organisationsLimit: 25 });
  await save('Organisation', { id: id('org'), distributorId: id('dist'), name: `${RUN} Org`, isEnabled: true });
  const email = `${RUN}-org@safety.test`;
  const user = await save('User', { fullName: 'Safety Org Admin', email, username: email, passwordHash: await bcrypt.hash(PASSWORD, 10), isEnabled: true, emailVerified: true });
  await save('UserRoleAssignment', { userId: user.id, distributorId: id('dist'), organisationId: id('org'), role: 'organisation_admin', isEnabled: true });
  const login = await http('POST', '/auth/login', null, { usernameOrEmail: email, password: PASSWORD, portal: 'distributor' }); // network member
  assert.equal(login.status, 201, JSON.stringify(login.payload));

  const created = await http('POST', '/societies', login.payload.accessToken, { name: `${RUN} New Society`, organisationId: id('org') });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  assert.match(created.payload.societyCode, /^SOC-[0-9A-F]{6}$/);

  const lookup = await http('GET', `/residential/society-lookup?code=${encodeURIComponent(created.payload.societyCode)}`);
  assert.equal(lookup.status, 200, JSON.stringify(lookup.payload));
  assert.equal(lookup.payload.id, created.payload.id);
  // Codes are matched case-insensitively and trimmed, whatever their format.
  const loose = await http('GET', `/residential/society-lookup?code=${encodeURIComponent(`  ${created.payload.societyCode.toLowerCase()} `)}`);
  assert.equal(loose.status, 200, JSON.stringify(loose.payload));
  assert.equal(loose.payload.id, created.payload.id);
  const other = await save('Society', { id: id('demo-format'), distributorId: id('dist'), organisationId: id('org'), name: `${RUN} Demo format`, isEnabled: true, societyCode: `Demo-${RUN.slice(-6)}` });
  const otherLookup = await http('GET', `/residential/society-lookup?code=${encodeURIComponent(other.societyCode.toUpperCase())}`);
  assert.equal(otherLookup.status, 200, JSON.stringify(otherLookup.payload));
  assert.equal(otherLookup.payload.id, other.id);

  // Any other insert path gets a code too, and two Societies never share one.
  const direct = await save('Society', { id: id('direct'), distributorId: id('dist'), organisationId: id('org'), name: `${RUN} Direct`, isEnabled: true });
  assert.match(direct.societyCode, /^SOC-[0-9A-F]{6}$/);
  assert.notEqual(direct.societyCode, created.payload.societyCode);
});

test('required secrets have no fallback and fail with a clear message', () => {
  withEnv({ JWT_SECRET: undefined, MAIL_FROM_ADDRESS: undefined }, () => {
    assert.throws(() => env.jwtSecret(), (e) => e.name === 'MissingEnvError' && /JWT_SECRET/.test(e.message) && /\.env\.example/.test(e.message));
    assert.throws(() => env.mailFromAddress(), /MAIL_FROM_ADDRESS/);
    assert.throws(() => env.assertRequiredEnv(), (e) => /JWT_SECRET/.test(e.message) && /MAIL_FROM_ADDRESS/.test(e.message));
  });
  withEnv({ JWT_SECRET: '   ' }, () => assert.throws(() => env.jwtSecret(), /JWT_SECRET/));
  withEnv({ JWT_SECRET: 'x'.repeat(40), MAIL_FROM_ADDRESS: 'no-reply@example.test' }, () => {
    assert.doesNotThrow(() => env.assertRequiredEnv());
  });

  const src = (p) => fs.readFileSync(path.join(__dirname, '..', 'src', p), 'utf8');
  assert.doesNotMatch(src('auth/jwt.strategy.ts'), /process\.env\.JWT_SECRET\s*(\|\||\?\?)/);
  assert.doesNotMatch(src('mail/mail.service.ts'), /MAIL_FROM_ADDRESS\s*(\|\||\?\?)/);
  assert.doesNotMatch(src('mail/mail.service.ts'), /@gmail\.com/);
  assert.match(src('main.ts'), /assertRequiredEnv\(\)/);
});

function fakeSeed() {
  const saved = [];
  const repo = { create: (v) => v, save: async (v) => { saved.push(v); return { id: `seeded-${saved.length}`, ...v }; } };
  const svc = new SeedService(repo, repo, repo, repo, repo, repo, repo, repo);
  return { svc, saved };
}

test('first Super Admin seed is refused without DEV_SUPERADMIN_PASSWORD and never uses a default', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'database', 'seed.service.ts'), 'utf8');
  assert.doesNotMatch(src, /bcrypt\.hash\(\s*['"`]/, 'no hard-coded password literal');

  for (const value of [undefined, '', 'too-short']) {
    const { svc, saved } = fakeSeed();
    await withEnv({ DEV_SUPERADMIN_PASSWORD: value }, () => svc.seedSuperAdmin());
    assert.equal(saved.length, 0, `no account created for ${JSON.stringify(value)}`);
  }

  const { svc, saved } = fakeSeed();
  const secret = crypto.randomBytes(12).toString('hex');
  await withEnv({ DEV_SUPERADMIN_PASSWORD: secret }, () => svc.seedSuperAdmin());
  assert.equal(saved.length, 2); // user + super_admin assignment
  assert.notEqual(saved[0].passwordHash, secret);
  assert.ok(await bcrypt.compare(secret, saved[0].passwordHash));
  assert.equal(saved[1].role, 'super_admin');
});
