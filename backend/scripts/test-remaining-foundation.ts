import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { OperationsAndInvitationScopeFoundation1710000004000 } from '../src/database/migrations/1710000004000-OperationsAndInvitationScopeFoundation';

const database = process.env.SQLITE_DB_PATH;
if (!database) throw new Error('Set SQLITE_DB_PATH to an isolated SQLite copy');
const source = new DataSource({ type: 'sqlite', database, migrations: [OperationsAndInvitationScopeFoundation1710000004000], synchronize: false });

async function main() {
  await source.initialize();
  try {
    const first = await source.runMigrations({ transaction: 'all' });
    console.log(`Applied ${first.length} remaining foundation migration(s).`);
    for (const table of ['invitations', 'maintenance_tasks', 'maintenance_task_assignments', 'maintenance_task_progress', 'maintenance_task_completions', 'society_head_appointments', 'society_notices', 'equipment_lifecycle_history']) {
      const rows = await source.query(`SELECT COUNT(id) AS count FROM ${table}`);
      console.log(`${table}: ${rows[0].count}`);
    }
    console.log('integrity:', (await source.query('PRAGMA integrity_check'))[0].integrity_check);
    console.log('foreign_keys:', (await source.query('PRAGMA foreign_key_check')).length);
    const second = await source.runMigrations({ transaction: 'all' });
    console.log(`Repeat applied ${second.length} remaining foundation migration(s).`);
  } finally { await source.destroy(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
