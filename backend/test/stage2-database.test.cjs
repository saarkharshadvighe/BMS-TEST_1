require('./helpers/test-env.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DataSource } = require('typeorm');
const { migrate, migrations, entities, history } = require('../dist/database/migration-registry');
const { SeedService } = require('../dist/database/seed.service');

async function fresh(t) {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities, migrations }).initialize();
  t.after(() => db.destroy());
  assert.equal((await migrate(db, true)).length, migrations.length);
  return db;
}

test('registry covers every migration in timestamp order and restores the seven-entry baseline', async t => {
  const files = fs.readdirSync(path.join(__dirname, '../src/database/migrations')).filter(f => f.endsWith('.ts')).sort();
  assert.deepEqual(migrations.map(m => m.name.slice(-13)), files.map(f => f.slice(0, 13)));
  const db = await fresh(t);
  await db.query('DELETE FROM migrations WHERE timestamp BETWEEN 1710000005000 AND 1710000007000');
  assert.equal((await migrate(db)).length, 3);
  assert.deepEqual(await history(db.createQueryRunner()), []);
  assert.equal((await migrate(db)).length, 0);
  assert.deepEqual(await db.query('PRAGMA foreign_key_check'), []);
  assert.equal((await db.query('PRAGMA foreign_key_list(societies)')).filter(f => f.from === 'builder_id').length, 1);
  await assert.rejects(migrate(db, true), /new database/);
});

test('incompatible existing definitions roll back DDL and ledger, unknown history fails closed', async t => {
  const db = await fresh(t);
  await db.query('DELETE FROM migrations WHERE timestamp >= 1710000009000');
  await db.query('ALTER TABLE complaints DROP COLUMN location');
  await db.query('ALTER TABLE complaints DROP COLUMN sensor_snapshot');
  await db.query('ALTER TABLE complaints ADD COLUMN sensor_snapshot integer');
  await assert.rejects(migrate(db), /Incompatible column: complaints.sensor_snapshot/);
  assert.equal((await db.query('PRAGMA table_info(complaints)')).some(c => c.name === 'location'), false);
  assert.equal((await history(db.createQueryRunner())).length, 1);
  assert.equal((await db.query('PRAGMA foreign_keys'))[0].foreign_keys, 1);
  await db.query('UPDATE migrations SET name = ? WHERE timestamp=1710000000000', ['unrecognized']);
  await assert.rejects(migrate(db), /migration history/);
});

test('normal bootstrap creates no distributor, explicit development fixture is idempotent', async t => {
  const db = await fresh(t);
  const repos = ['Distributor','Organisation','Society','Tower','Device','User','Role','UserRoleAssignment']
    .map(name => db.getRepository(name));
  const service = new SeedService(...repos);
  const prior = { ...process.env };
  t.after(() => {
    for (const key of ['NODE_ENV', 'ENABLE_DEMO_FIXTURES', 'DEV_SUPERADMIN_PASSWORD']) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  delete process.env.DEV_SUPERADMIN_PASSWORD;
  process.env.NODE_ENV = 'production';
  process.env.ENABLE_DEMO_FIXTURES = 'true';
  await service.onApplicationBootstrap();
  assert.equal(await repos[0].count(), 0);
  process.env.NODE_ENV = 'development';
  delete process.env.ENABLE_DEMO_FIXTURES;
  await service.onApplicationBootstrap();
  assert.equal(await repos[0].count(), 0);
  process.env.ENABLE_DEMO_FIXTURES = 'true';
  await service.onApplicationBootstrap();
  const before = await repos[0].find();
  assert.equal(before.length, 1);
  assert.doesNotMatch(before[0].name, /saark/i);
  await service.onApplicationBootstrap();
  delete process.env.ENABLE_DEMO_FIXTURES;
  await service.onApplicationBootstrap();
  assert.deepEqual(await repos[0].find(), before);
});

test('populated five-entry upgrade preserves users, defaults, distributor identity and history', async t => {
  const db = await fresh(t);
  const q = db.createQueryRunner();
  // Build a prior schema in memory only. No credentials or runtime files are needed.
  for (const Migration of migrations.slice(5).reverse()) {
    await new Migration().down(q);
  }
  await db.query('DELETE FROM migrations WHERE timestamp >= 1710000005000');
  const old = await db.query('SELECT * FROM migrations ORDER BY id');
  const marker = require('node:crypto').randomUUID();
  await db.query("INSERT INTO users(id,full_name,email,username,password_hash) VALUES ('u','QA','fixture@example.invalid','fixture',?)", [marker]);
  await db.query("INSERT INTO distributors(id,name,owner_name,organisations_limit) VALUES ('d','Legacy network','QA',25)");
  const [before] = await db.query('SELECT * FROM distributors');
  assert.equal((await migrate(db)).length, 5);
  const [user] = await db.query('SELECT * FROM users');
  assert.ok(user.password_hash === marker);
  assert.equal(user.email_verified, 1);
  assert.equal(user.must_change_password, 0);
  const [after] = await db.query('SELECT * FROM distributors');
  assert.deepEqual(after, { ...before, allow_join_requests: 1 });
  assert.deepEqual(await db.query('SELECT * FROM migrations ORDER BY id LIMIT 5'), old);
  assert.equal((await migrate(db)).length, 0);
});
