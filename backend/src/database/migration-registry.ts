import { DataSource, MigrationExecutor, QueryRunner, TableForeignKey } from 'typeorm';
import * as path from 'path';
import { BuilderSocietyFoundation1710000000000 } from './migrations/1710000000000-BuilderSocietyFoundation';
import { InvitationBuilderScope1710000001000 } from './migrations/1710000001000-InvitationBuilderScope';
import { InvitationState1710000002000 } from './migrations/1710000002000-InvitationState';
import { StaffAndProjectHandoverFoundation1710000003000 } from './migrations/1710000003000-StaffAndProjectHandoverFoundation';
import { OperationsAndInvitationScopeFoundation1710000004000 } from './migrations/1710000004000-OperationsAndInvitationScopeFoundation';
import { BusinessOnboardingAndEmailStatus1710000005000 } from './migrations/1710000005000-BusinessOnboardingAndEmailStatus';
import { InvitationReplacementFlag1710000006000 } from './migrations/1710000006000-InvitationReplacementFlag';
import { JoinRequestsAndEmailVerification1710000007000 } from './migrations/1710000007000-JoinRequestsAndEmailVerification';
import { UserMustChangePassword1710000008000 } from './migrations/1710000008000-UserMustChangePassword';
import { ComplaintLocationSensorSnapshot1710000009000 } from './migrations/1710000009000-ComplaintLocationSensorSnapshot';

export const migrations = [
  BuilderSocietyFoundation1710000000000,
  InvitationBuilderScope1710000001000,
  InvitationState1710000002000,
  StaffAndProjectHandoverFoundation1710000003000,
  OperationsAndInvitationScopeFoundation1710000004000,
  BusinessOnboardingAndEmailStatus1710000005000,
  InvitationReplacementFlag1710000006000,
  JoinRequestsAndEmailVerification1710000007000,
  UserMustChangePassword1710000008000,
  ComplaintLocationSensorSnapshot1710000009000,
];
export const entities = [path.join(__dirname, '..', '**', '*.entity.{ts,js}')];

const migrationIndexes: Array<[string, string, string[]]> = [
  ['IDX_societies_builder_id', 'societies', ['builder_id']],
  ['IDX_user_role_assignments_builder_id', 'user_role_assignments', ['builder_id']],
  ['IDX_invitations_status', 'invitations', ['status']],
  ['IDX_equipment_history_device_created', 'equipment_lifecycle_history', ['device_id', 'created_at']],
  ['IDX_handover_history_entity', 'project_handover_history', ['entity_type', 'entity_id']],
  ['IDX_handover_requests_project_status', 'project_handover_requests', ['project_id', 'status']],
  ['IDX_head_appointments_society_status', 'society_head_appointments', ['society_id', 'status']],
  ['IDX_invitations_society', 'invitations', ['society_id']],
  ['IDX_maintenance_tasks_society_status', 'maintenance_tasks', ['society_id', 'status']],
  ['IDX_society_notices_society_status', 'society_notices', ['society_id', 'status']],
  ['IDX_staff_assignments_society', 'staff_assignments', ['society_id']],
  ['IDX_staff_assignments_user', 'staff_assignments', ['user_id']],
  ['IDX_task_assignments_task', 'maintenance_task_assignments', ['task_id']],
  ['IDX_task_completions_task', 'maintenance_task_completions', ['task_id']],
  ['IDX_task_progress_task_created', 'maintenance_task_progress', ['task_id', 'created_at']],
];

// Single-column references required by the entity and foundation schemas.
const references: [string, string, string, 'NO ACTION' | 'CASCADE' | 'SET NULL'][] = [
  ['devices', 'tower_id', 'towers', 'NO ACTION'],
  ['equipment_lifecycle_history', 'device_id', 'devices', 'CASCADE'],
  ['equipment_lifecycle_history', 'from_society_id', 'societies', 'SET NULL'],
  ['equipment_lifecycle_history', 'from_tower_id', 'towers', 'SET NULL'],
  ['equipment_lifecycle_history', 'performed_by_user_id', 'users', 'SET NULL'],
  ['equipment_lifecycle_history', 'to_society_id', 'societies', 'SET NULL'],
  ['equipment_lifecycle_history', 'to_tower_id', 'towers', 'SET NULL'],
  ['flats', 'tower_id', 'towers', 'NO ACTION'],
  ['invitations', 'society_id', 'societies', 'SET NULL'],
  ['maintenance_task_assignments', 'assigned_by_user_id', 'users', 'SET NULL'],
  ['maintenance_task_assignments', 'staff_assignment_id', 'staff_assignments', 'CASCADE'],
  ['maintenance_task_assignments', 'task_id', 'maintenance_tasks', 'CASCADE'],
  ['maintenance_task_completions', 'completed_by_user_id', 'users', 'SET NULL'],
  ['maintenance_task_completions', 'task_id', 'maintenance_tasks', 'CASCADE'],
  ['maintenance_task_completions', 'verified_by_user_id', 'users', 'SET NULL'],
  ['maintenance_task_progress', 'changed_by_user_id', 'users', 'SET NULL'],
  ['maintenance_task_progress', 'task_id', 'maintenance_tasks', 'CASCADE'],
  ['maintenance_tasks', 'device_id', 'devices', 'SET NULL'],
  ['maintenance_tasks', 'flat_id', 'flats', 'SET NULL'],
  ['maintenance_tasks', 'society_id', 'societies', 'CASCADE'],
  ['maintenance_tasks', 'tower_id', 'towers', 'SET NULL'],
  ['organisations', 'distributor_id', 'distributors', 'NO ACTION'],
  ['organisations', 'parent_organisation_id', 'organisations', 'NO ACTION'],
  ['project_handover_history', 'changed_by_user_id', 'users', 'NO ACTION'],
  ['project_handover_history', 'handover_request_id', 'project_handover_requests', 'NO ACTION'],
  ['project_handover_requests', 'accepted_by_user_id', 'users', 'SET NULL'],
  ['project_handover_requests', 'project_id', 'projects', 'SET NULL'],
  ['project_handover_requests', 'requested_by_user_id', 'users', 'SET NULL'],
  ['project_handover_requests', 'source_builder_id', 'builders', 'SET NULL'],
  ['project_handover_requests', 'source_organisation_id', 'organisations', 'SET NULL'],
  ['project_handover_requests', 'target_builder_id', 'builders', 'SET NULL'],
  ['project_handover_requests', 'target_organisation_id', 'organisations', 'SET NULL'],
  ['societies', 'builder_id', 'builders', 'NO ACTION'],
  ['societies', 'organisation_id', 'organisations', 'NO ACTION'],
  ['society_head_appointments', 'appointed_by_user_id', 'users', 'SET NULL'],
  ['society_head_appointments', 'invitation_id', 'invitations', 'SET NULL'],
  ['society_head_appointments', 'revoked_by_user_id', 'users', 'SET NULL'],
  ['society_head_appointments', 'society_id', 'societies', 'CASCADE'],
  ['society_head_appointments', 'user_id', 'users', 'SET NULL'],
  ['society_notices', 'author_user_id', 'users', 'SET NULL'],
  ['society_notices', 'society_id', 'societies', 'CASCADE'],
  ['staff_assignments', 'society_id', 'societies', 'NO ACTION'],
  ['staff_assignments', 'user_id', 'users', 'NO ACTION'],
  ['towers', 'society_id', 'societies', 'NO ACTION'],
  ['user_role_assignments', 'builder_id', 'builders', 'NO ACTION'],
  ['user_role_assignments', 'user_id', 'users', 'NO ACTION'],
];

type Column = { name: string; type: string; notnull: number; pk: number; dflt_value: string | null };

function signature(c: Column) {
  let value = c.dflt_value;
  if (value === 'CURRENT_TIMESTAMP') value = "datetime('now')";
  if (value === 'true') value = '1';
  if (value === 'false') value = '0';
  return JSON.stringify([c.type.toLowerCase(), c.notnull, c.pk, value]);
}

async function indexColumns(q: QueryRunner, name: string): Promise<string> {
  const cols = await q.query('SELECT name FROM pragma_index_info(?) ORDER BY seqno', [name]);
  return cols.map(c => c.name).join(',');
}

// Compare physical definitions with a separate empty entity schema. Never
// synchronize the populated target. Extra application tables remain untouched.
async function verifyColumns(q: QueryRunner) {
  const expected = new DataSource({ type: 'sqlite', database: ':memory:', entities, synchronize: true });
  await expected.initialize();
  try {
    const ref = expected.createQueryRunner();
    for (const { tableName: table } of expected.entityMetadatas) {
      const sql = 'SELECT * FROM pragma_table_info(?)';
      const actual: Column[] = await q.query(sql, [table]);
      for (const col of await ref.query(sql, [table]) as Column[]) {
        const match = actual.find(c => c.name === col.name);
        if (!match || signature(match) !== signature(col)) {
          throw new Error('Incompatible column: ' + table + '.' + col.name);
        }
      }
      const unique = "SELECT name FROM pragma_index_list(?) WHERE [unique]=1 AND origin!='pk' AND partial=0";
      const target = await Promise.all((await q.query(unique, [table])).map(i => indexColumns(q, i.name)));
      for (const idx of await ref.query(unique, [table])) {
        if (!target.includes(await indexColumns(ref, idx.name))) throw new Error('Missing unique key on ' + table);
      }
    }
  } finally { await expected.destroy(); }
}

async function reconcile(q: QueryRunner) {
  // Early 7000 installations omitted two inherited BaseAuditEntity fields.
  for (const table of ['join_requests', 'email_verification_codes']) {
    for (const [column, ddl] of [['updated_by', 'varchar'], ['is_enabled', 'boolean NOT NULL DEFAULT 1']]) {
      if (!(await q.hasColumn(table, column))) await q.query('ALTER TABLE "' + table + '" ADD COLUMN "' + column + '" ' + ddl);
    }
  }
  await verifyColumns(q);
  for (const table of new Set(references.map(r => r[0]))) {
    const sql = 'SELECT * FROM pragma_foreign_key_list(?)';
    const existing = await q.query(sql, [table]);
    const missing: TableForeignKey[] = [];
    for (const [, column, target, onDelete] of references.filter(r => r[0] === table)) {
      const found = existing.filter(f => f.from === column);
      if (found.some(f => f.table !== target || f.to !== 'id' || f.on_delete !== onDelete || f.on_update !== 'NO ACTION')) {
        throw new Error('Conflicting foreign key: ' + table + '.' + column);
      }
      if (!found.length) missing.push(new TableForeignKey({
        columnNames: [column], referencedTableName: target, referencedColumnNames: ['id'], onDelete
      }));
    }
    // Early entity-built databases could contain the same Builder FK twice.
    const duplicateBuilder = table === 'societies' && existing.filter(f => f.from === 'builder_id').length === 2;
    if (missing.length || duplicateBuilder) {
      // SQLite rebuilds the table when adding keys. Refuse custom triggers.
      if ((await q.query("SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name=?", [table])).length) {
        throw new Error('Review custom triggers before migrating ' + table);
      }
      // Check that SQLite's table copy preserves every value, including nulls.
      const projection = (await q.query('SELECT name FROM pragma_table_info(?)', [table]))
        .map(c => '"' + c.name.replace(/"/g, '""') + '"').join(',');
      const rows = 'SELECT ' + projection + ' FROM "' + table + '"';
      await q.query('CREATE TEMP TABLE stage2_before AS ' + rows);
      if (duplicateBuilder) {
        const current = await q.getTable(table);
        const builder = current.foreignKeys.find(f => f.columnNames[0] === 'builder_id');
        if (!builder) throw new Error('Cannot identify duplicate Builder constraint');
        await q.dropForeignKey(table, builder);
      }
      if (missing.length) await q.createForeignKeys(table, missing);
      const original = 'SELECT * FROM temp.stage2_before';
      if ((await q.query(rows + ' EXCEPT ' + original + ' LIMIT 1')).length ||
          (await q.query(original + ' EXCEPT ' + rows + ' LIMIT 1')).length) {
        throw new Error('Data changed while rebuilding ' + table);
      }
      await q.query('DROP TABLE temp.stage2_before');
      const after = await q.query(sql, [table]);
      if (duplicateBuilder && after.filter(f => f.from === 'builder_id').length !== 1) throw new Error('Builder key mismatch');
      for (const fk of missing) {
        if (!after.some(f => f.from === fk.columnNames[0] && f.table === fk.referencedTableName && f.to === 'id' && f.on_delete === fk.onDelete)) {
          throw new Error('Foreign key creation failed on ' + table);
        }
      }
    }
  }
  for (const [name, table, columns] of migrationIndexes) {
    await q.query('CREATE INDEX IF NOT EXISTS "' + name + '" ON "' + table + '" (' + columns.join(',') + ')');
    const [index] = await q.query('SELECT * FROM pragma_index_list(?) WHERE name=?', [table, name]);
    if (!index || index.partial || index.unique || await indexColumns(q, name) !== columns.join(',')) {
      throw new Error('Incompatible index: ' + name);
    }
  }
  await verifyColumns(q);
  if ((await q.query('PRAGMA foreign_key_check')).length) throw new Error('Foreign key check failed');
  const [integrity] = await q.query('PRAGMA integrity_check');
  if (integrity.integrity_check !== 'ok') throw new Error('SQLite integrity check failed');
}

export async function history(q: QueryRunner) {
  const rows = await q.hasTable('migrations') ? await q.query('SELECT timestamp,name FROM migrations ORDER BY timestamp') : [];
  const names = migrations.map(m => m.name);
  const recorded = new Set<string>();
  for (const row of rows) {
    if (!names.includes(row.name) || recorded.has(row.name) || String(row.timestamp) !== row.name.slice(-13)) {
      throw new Error('Unrecognized or duplicate migration history');
    }
    recorded.add(row.name);
  }
  // The old initializer recorded 0000..4000 then 8000..9000.
  // Repair that known gap or a prefix only. Unknown gaps need investigation.
  const sorted = names.filter(name => recorded.has(name));
  const old = [...names.slice(0, 5), ...names.slice(8, 10)];
  if (sorted.join() !== names.slice(0, sorted.length).join() && sorted.join() !== old.join()) {
    throw new Error('Unexpected gap in migration history');
  }
  return names.filter(name => !recorded.has(name));
}

export async function migrate(source: DataSource, fresh = false) {
  if (source.options.type !== 'sqlite') throw new Error('This registry requires SQLite');
  const q = source.createQueryRunner();
  // Disable FK actions only during transactional SQLite table rebuilds.
  // Check every reference before committing, including existing data.
  await q.query('PRAGMA foreign_keys=OFF');
  try {
    await q.startTransaction();
    if (fresh) {
      if ((await q.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).length) {
        throw new Error('Initialization requires a new database');
      }
      await source.synchronize();
    }
    const pending = await history(q);
    const executor = new MigrationExecutor(source, q);
    const applied = await executor.executePendingMigrations();
    if (applied.map(m => m.name).join() !== pending.join() || (await history(q)).length) {
      throw new Error('Migration history does not match the registry');
    }
    await reconcile(q);
    await q.commitTransaction();
    return applied;
  } catch (error) {
    if (q.isTransactionActive) await q.rollbackTransaction();
    throw error;
  } finally {
    await q.query('PRAGMA foreign_keys=ON');
    await q.release();
  }
}
