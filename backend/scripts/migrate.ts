import 'reflect-metadata';
import { existsSync } from 'fs';
import { DataSource } from 'typeorm';
import { history, migrate, migrations } from '../src/database/migration-registry';

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_MIGRATION !== 'true') {
    throw new Error('Migration refuses production without explicit ALLOW_PRODUCTION_MIGRATION=true');
  }
  const database = process.env.SQLITE_DB_PATH || 'saark_bms.sqlite';
  if (!existsSync(database)) throw new Error('Database absent. Use db:init for a new dev database.');
  const ds = await new DataSource({ type: 'sqlite', database, migrations, synchronize: false }).initialize();
  try {
    if (process.argv.includes('--show')) {
      console.log('Pending migrations:', await history(ds.createQueryRunner()));
    } else if (process.argv.includes('--revert')) {
      await history(ds.createQueryRunner());
      const [last] = await ds.query('SELECT timestamp FROM migrations ORDER BY id DESC LIMIT 1');
      const [newest] = await ds.query('SELECT MAX(timestamp) AS timestamp FROM migrations');
      if (!last || last.timestamp !== newest.timestamp) {
        throw new Error('Unsafe revert order. Restore a verified backup instead.');
      }
      await ds.undoLastMigration({ transaction: 'all' });
    } else {
      console.log('Schema verified. Migrations applied:', (await migrate(ds)).length);
    }
  } finally { await ds.destroy(); }
}
main().catch(error => { console.error(error.message.split(' -- PARAMETERS:')[0]); process.exitCode = 1; });
