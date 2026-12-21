// Distributor approval to first sign-in (2026-12-21), over real HTTP on a
// fresh SQLite database: apply -> Super Admin approves -> the approval email
// carries a one-time activation link -> the link is verified -> the
// distributor sets a password -> signs in with email and that password.
// Only the SMTP hand-off is captured; the real MailService builds the email.
require('reflect-metadata');

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { ValidationPipe } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');

let app;
let dbPath;
let baseUrl;
const outbox = [];
const savedFrontendUrl = process.env.FRONTEND_URL;

const superAdmin = {
  userId: 'activation-e2e-admin', username: 'activation-e2e-admin', email: 'admin@example.test', fullName: 'E2E Admin',
  activeAssignment: { id: 'a-super', role: 'super_admin', distributorId: null, organisationId: null, builderId: null, societyId: null, towerId: null, flatId: null },
  assignments: [],
  workspace: { portal: 'platform_admin', assignmentId: 'a-super', role: 'super_admin' },
};

async function call(method, route, body) {
  const res = await fetch(`${baseUrl}${route}`, {
    method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

before(async () => {
  dbPath = path.join(os.tmpdir(), `saark-activation-e2e-${process.pid}.sqlite`);
  const { spawnSync } = require('node:child_process');
  const initEnv = { ...process.env, SQLITE_DB_PATH: dbPath };
  for (const key of ['DATABASE_URL', 'DEV_SUPERADMIN_EMAIL', 'DEV_SUPERADMIN_PASSWORD', 'NODE_ENV']) delete initEnv[key];
  const init = spawnSync(process.execPath, ['-r', 'ts-node/register', 'scripts/init-dev-db.ts'], {
    cwd: path.join(__dirname, '..'), env: initEnv, encoding: 'utf8',
  });
  if (init.status !== 0) throw new Error(`db:init failed: ${init.stderr || init.stdout}`);
  process.env.SQLITE_DB_PATH = dbPath;
  process.env.FRONTEND_URL = 'https://frontend.example.test';

  // Every MailService instance gets a transport that records instead of sending.
  require('nodemailer').createTransport = () => ({ sendMail: async (msg) => { outbox.push(msg); return { messageId: 'captured' }; } });
  const { AppModule } = require('../dist/app.module');
  const { JwtAuthGuard } = require('../dist/common/guards/jwt-auth.guard');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(JwtAuthGuard)
    .useValue({ canActivate: (ctx) => { ctx.switchToHttp().getRequest().user = superAdmin; return true; } })
    .compile();
  app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  await app.listen(0);
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  if (app) await app.close();
  if (savedFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = savedFrontendUrl;
  try { fs.rmSync(dbPath, { force: true }); } catch {}
});

test('approved distributor activates from the email link, sets a password and signs in', async () => {
  const email = `distributor-${process.pid}@example.test`;
  const applied = await call('POST', '/distributor-applications', {
    companyName: `E2E Distribution ${process.pid}`, contactName: 'E2E Contact', contactEmail: email,
    contactMobile: '9000000000', operatingRegion: 'Pune',
  });
  assert.equal(applied.status, 201, JSON.stringify(applied.body));

  // Before approval there is no account.
  const early = await call('POST', '/auth/login', { usernameOrEmail: email, password: 'Distributor-Pass-123', portal: 'distributor' });
  assert.notEqual(early.status, 201);

  const approved = await call('POST', `/admin/distributor-applications/${applied.body.id}/approve`, {});
  assert.equal(approved.status, 201, JSON.stringify(approved.body));
  assert.equal(approved.body.application.status, 'Approved');

  // The approval email goes to the applicant and links to the activation page.
  const msg = outbox.find((m) => m.to === email);
  assert.ok(msg, 'approval email sent');
  const link = (msg.html.match(/href="([^"]*activate-account\?token=[^"]+)"/) || [])[1];
  assert.ok(link, 'activation link in email');
  assert.ok(link.startsWith('https://frontend.example.test/#/activate-account?token='), link);
  const token = new URL(link.replace('/#/', '/')).searchParams.get('token');
  assert.match(token, /^[0-9a-f]{48}$/);
  assert.match(msg.html, /expires in 7 days and can only be used once/);

  // Opening the link verifies the invitation (what the activation page does on load).
  const verified = await call('POST', '/invitations/verify', { token });
  assert.equal(verified.status, 201, JSON.stringify(verified.body));
  assert.equal(verified.body.email, email);
  assert.equal(verified.body.role, 'distributor_admin');

  // Set password page: too-short passwords are refused, a valid one activates.
  const short = await call('POST', '/invitations/activate', { token, password: 'short' });
  assert.equal(short.status, 400);
  const activated = await call('POST', '/invitations/activate', { token, password: 'Distributor-Pass-123' });
  assert.equal(activated.status, 201, JSON.stringify(activated.body));

  // The link works once only.
  const reused = await call('POST', '/invitations/activate', { token, password: 'Another-Pass-456' });
  assert.equal(reused.status, 400);
  assert.equal((await call('POST', '/invitations/verify', { token })).status, 400);

  // Sign in with email and the chosen password.
  const wrong = await call('POST', '/auth/login', { usernameOrEmail: email, password: 'Wrong-Pass-000', portal: 'distributor' });
  assert.equal(wrong.status, 401);
  const login = await call('POST', '/auth/login', { usernameOrEmail: email, password: 'Distributor-Pass-123', portal: 'distributor' });
  assert.equal(login.status, 201, JSON.stringify(login.body));
  assert.ok(login.body.accessToken);
  assert.equal(login.body.user.workspace.role, 'distributor_admin');
  assert.equal(login.body.user.workspace.distributorId, approved.body.distributor.id);
});
