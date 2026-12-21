import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';

export const SUPPORTED_MIGRATION_NAMES = new Set([
  'AddDesiredRegisters1700000000001',
  'AddCommitBoundaryColumns1700000000002',
  'AddWriteCommandsTable1700000000003',
  'AddPerSlaveTimingColumns1700000000004',
  'AddDeviceRecoveryFreshnessConfig1700000000005',
  'AddRemainingDeviceTimingColumns1700000000006',
  // Business foundation migrations from npm run migration:foundation.
  'BuilderSocietyFoundation1710000000000',
  'InvitationBuilderScope1710000001000',
  'InvitationState1710000002000',
  'StaffAndProjectHandoverFoundation1710000003000',
  'OperationsAndInvitationScopeFoundation1710000004000',
  'AddUserFirebaseUid1710000005000',
  'ResidentModule1710000010000',
]);

const REQUIRED_SCHEMA_TABLES: Record<string, string[]> = {
  users: ['id', 'username', 'password_hash', 'is_enabled'],
  user_role_assignments: ['id', 'user_id', 'role', 'is_enabled'],
  distributors: ['id', 'name', 'owner_name'],
  organisations: ['id', 'name', 'distributor_id'],
  societies: ['id', 'name', 'distributor_id', 'organisation_id'],
  towers: ['id', 'name', 'society_id'],
  devices: ['id', 'tower_id', 'holding_registers', 'connection_status'],
  broker_settings: ['id', 'mqtt_host', 'mqtt_port'],
};

export async function configureSqlitePragmas(ds: DataSource, isMemory = false): Promise<void> {
  await ds.query('PRAGMA foreign_keys = ON');
  await ds.query('PRAGMA busy_timeout = 5000');
  if (!isMemory) {
    await ds.query('PRAGMA journal_mode = WAL');
    await ds.query('PRAGMA synchronous = NORMAL');
  }
}

export async function inspectSqliteCompatibility(ds: DataSource): Promise<{
  state: 'empty' | 'compatible_legacy' | 'partially_migrated' | 'migrated' | 'unknown' | 'incompatible';
  tables: string[];
  appliedMigrations: string[];
  reason?: string;
}> {
  const integrityRes = await ds.query('PRAGMA integrity_check');
  const integrity = String(integrityRes?.[0]?.integrity_check || 'unknown');
  if (integrity !== 'ok') {
    return { state: 'incompatible', tables: [], appliedMigrations: [], reason: `SQLite integrity_check failed: ${integrity}` };
  }

  const rawTables: Array<{ name: string }> = await ds.query(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
  );
  const tableSet = new Set(rawTables.map((t) => t.name));
  const tables = Array.from(tableSet);

  if (tables.length === 0) {
    return { state: 'empty', tables, appliedMigrations: [] };
  }

  const appTableHits = Object.keys(REQUIRED_SCHEMA_TABLES).filter((t) => tableSet.has(t)).length;
  if (appTableHits === 0) {
    return {
      state: 'unknown',
      tables,
      appliedMigrations: [],
      reason: 'Unrecognized database containing unrelated tables',
    };
  }

  for (const [tbl, reqCols] of Object.entries(REQUIRED_SCHEMA_TABLES)) {
    if (!tableSet.has(tbl)) {
      return {
        state: 'incompatible',
        tables,
        appliedMigrations: [],
        reason: `Incompatible or partial schema: missing required table "${tbl}"`,
      };
    }
    const cols: Array<{ name: string }> = await ds.query(`PRAGMA table_info("${tbl}")`);
    const colNames = new Set(cols.map((c) => c.name));
    for (const col of reqCols) {
      if (!colNames.has(col)) {
        return {
          state: 'incompatible',
          tables,
          appliedMigrations: [],
          reason: `Incompatible schema: missing required column "${tbl}.${col}"`,
        };
      }
    }
  }

  let appliedMigrations: string[] = [];
  if (tableSet.has('migrations')) {
    const migRows: Array<{ name: string }> = await ds.query(`SELECT name FROM "migrations"`);
    appliedMigrations = migRows.map((m) => String(m.name));
    for (const m of appliedMigrations) {
      if (!SUPPORTED_MIGRATION_NAMES.has(m)) {
        return {
          state: 'incompatible',
          tables,
          appliedMigrations,
          reason: `Unsupported migration history entry: "${m}"`,
        };
      }
    }
    if (appliedMigrations.length === SUPPORTED_MIGRATION_NAMES.size) {
      return { state: 'migrated', tables, appliedMigrations };
    }
    return { state: 'partially_migrated', tables, appliedMigrations };
  }

  return { state: 'compatible_legacy', tables, appliedMigrations };
}

export async function adoptOrMigrateSqliteDatabase(
  ds: DataSource,
  opts: { allowInitEmpty?: boolean } = {},
): Promise<{ status: 'initialized_empty' | 'migrated' | 'up_to_date'; applied: string[] }> {
  const isMemory = ds.options.database === ':memory:';
  await configureSqlitePragmas(ds, isMemory);

  const compat = await inspectSqliteCompatibility(ds);

  if (compat.state === 'empty') {
    if (!opts.allowInitEmpty) {
      throw new Error('Genuinely empty database; pass allowInitEmpty=true for explicit fresh initialization');
    }
    await ds.synchronize(false);
    const ran = await ds.runMigrations({ transaction: 'all' });
    return { status: 'initialized_empty', applied: ran.map((m) => m.name) };
  }

  if (compat.state === 'unknown' || compat.state === 'incompatible') {
    throw new Error(compat.reason || `Refusing to migrate ${compat.state} database`);
  }

  const ran = await ds.runMigrations({ transaction: 'all' });
  return {
    status: ran.length > 0 ? 'migrated' : 'up_to_date',
    applied: ran.map((m) => m.name),
  };
}

export async function createConsistentSqliteBackup(
  ds: DataSource,
  backupFilePath: string,
): Promise<{ ok: boolean; integrity: string }> {
  const resolvedBackup = path.resolve(backupFilePath || '');
  if (!backupFilePath || backupFilePath.trim() === ':memory:') {
    throw new Error('Invalid backup destination path');
  }
  const activeDb = String(ds.options.database || '');
  if (activeDb && activeDb !== ':memory:' && path.resolve(activeDb) === resolvedBackup) {
    throw new Error('Backup destination cannot overwrite the active database');
  }
  if (fs.existsSync(resolvedBackup)) {
    throw new Error(`Backup destination already exists: ${resolvedBackup}`);
  }
  const escaped = resolvedBackup.replace(/'/g, "''");
  await ds.query(`VACUUM INTO '${escaped}'`);
  const verifyDs = new DataSource({
    type: 'sqlite',
    database: resolvedBackup,
    synchronize: false,
  });
  await verifyDs.initialize();
  try {
    const res = await verifyDs.query('PRAGMA integrity_check');
    const integrity = String(res?.[0]?.integrity_check || 'unknown');
    if (integrity !== 'ok') {
      throw new Error(`Backup integrity check failed: ${integrity}`);
    }
    return { ok: true, integrity };
  } finally {
    await verifyDs.destroy();
  }
}

export async function restoreConsistentSqliteBackup(
  backupFilePath: string,
  targetDbPath: string,
): Promise<{ ok: boolean; integrity: string }> {
  const resolvedSrc = path.resolve(backupFilePath || '');
  const resolvedDst = path.resolve(targetDbPath || '');
  if (!fs.existsSync(resolvedSrc)) {
    throw new Error(`Backup source does not exist: ${resolvedSrc}`);
  }
  if (resolvedSrc === resolvedDst) {
    throw new Error('Restore target must differ from backup source');
  }
  const verifyDs = new DataSource({
    type: 'sqlite',
    database: resolvedSrc,
    synchronize: false,
  });
  await verifyDs.initialize();
  try {
    const compat = await inspectSqliteCompatibility(verifyDs);
    if (compat.state === 'unknown' || compat.state === 'incompatible' || compat.state === 'empty') {
      throw new Error(compat.reason || `Backup schema rejected (${compat.state})`);
    }
    fs.copyFileSync(resolvedSrc, resolvedDst);
    return { ok: true, integrity: 'ok' };
  } finally {
    await verifyDs.destroy();
  }
}
