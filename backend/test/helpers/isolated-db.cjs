require('./test-env.cjs');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DataSource } = require('typeorm');
const { entities, migrations, migrate } = require('../../dist/database/migration-registry');

// AppModule reads this path at import time. Never inherit a runtime database,
// including one explicitly set by a parent process or a developer's .env.
function useIsolatedDatabase(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-test-'));
  const database = path.join(dir, 'fixture.sqlite');
  process.env.SQLITE_DB_PATH = database;
  process.env.NODE_ENV = 'test';
  process.env.DEV_SUPERADMIN_PASSWORD = '';
  process.env.DEV_SUPERADMIN_EMAIL = '';
  process.env.ENABLE_DEMO_FIXTURES = 'false';
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  // Finish before AppModule imports and before any suite-level hooks run.
  execFileSync(process.execPath, [__filename, label], { stdio: 'pipe' });
  return database;
}

if (require.main === module) {
  const label = process.argv[2];
  const database = process.env.SQLITE_DB_PATH;
  if (process.env.NODE_ENV !== 'test' || !database || fs.existsSync(database) ||
      path.basename(database) !== 'fixture.sqlite' || !path.basename(path.dirname(database)).startsWith('saark-test-')) {
    throw new Error('Expected an unused worker fixture path');
  }
  (async () => {
    const source = await new DataSource({ type: 'sqlite', database, entities, migrations }).initialize();
    try {
      await migrate(source, true);
      if (['business-onboarding', 'join-requests', 'scope'].includes(label)) {
        for (const id of ['a', 'b']) {
          const dist = await source.getRepository('Distributor').save({
            name: 'Fixture Distributor ' + id, ownerName: 'QA', organisationsLimit: 25
          });
          if (label === 'scope') {
            const org = await source.getRepository('Organisation').save({
              name: 'Fixture Organisation ' + id, distributorId: dist.id, deviceLimit: 100, isPaid: false
            });
            await source.getRepository('Builder').save({
              name: 'Fixture Builder ' + id, distributorId: dist.id, organisationId: org.id
            });
          }
        }
      }
    } finally { await source.destroy(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { useIsolatedDatabase };
