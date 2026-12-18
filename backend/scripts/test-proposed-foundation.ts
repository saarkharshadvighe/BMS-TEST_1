import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { StaffAndProjectHandoverFoundation1710000003000 } from '../src/database/migrations/1710000003000-StaffAndProjectHandoverFoundation';

const database = process.env.SQLITE_DB_PATH;
if (!database) throw new Error('Set SQLITE_DB_PATH to an isolated SQLite copy');

const dataSource = new DataSource({
  type: 'sqlite',
  database,
  migrations: [StaffAndProjectHandoverFoundation1710000003000],
  synchronize: false,
});

async function main() {
  await dataSource.initialize();
  try {
    const applied = await dataSource.runMigrations({ transaction: 'all' });
    console.log(`Applied ${applied.length} proposed migration(s).`);
    for (const table of ['roles', 'staff_assignments', 'project_handover_requests', 'project_handover_history']) {
      const rows = await dataSource.query(`SELECT COUNT(*) AS count FROM ${table}`);
      console.log(`${table}: ${rows[0].count}`);
    }
    console.log('integrity:', (await dataSource.query('PRAGMA integrity_check'))[0].integrity_check);
    console.log('foreign_keys:', (await dataSource.query('PRAGMA foreign_key_check')).length);
  } finally { await dataSource.destroy(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
