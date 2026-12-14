import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';

export async function configureSqlitePragmas(ds: DataSource, isMemory = false): Promise<void> {
  await ds.query('PRAGMA foreign_keys = ON');
  await ds.query('PRAGMA busy_timeout = 5000');
  if (!isMemory) {
    await ds.query('PRAGMA journal_mode = WAL');
    await ds.query('PRAGMA synchronous = NORMAL');
  }
}

export async function adoptOrMigrateSqliteDatabase(
  ds: DataSource,
  opts: { allowInitEmpty?: boolean } = {},
): Promise<{ status: 'initialized_empty' | 'migrated' | 'up_to_date'; applied: string[] }> {
  const isMemory = ds.options.database === ':memory:';
  await configureSqlitePragmas(ds, isMemory);

  const tables: Array<{ name: string }> = await ds.query(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('devices', 'migrations')`,
  );
  const hasDevices = tables.some((t) => t.name === 'devices');

  if (!hasDevices) {
    if (!opts.allowInitEmpty) {
      throw new Error('Unrecognized or empty database; pass allowInitEmpty=true for fresh initialization');
    }
    await ds.synchronize(false);
    const ran = await ds.runMigrations({ transaction: 'all' });
    return { status: 'initialized_empty', applied: ran.map((m) => m.name) };
  }

  // Verify legacy schema compatibility before running migrations
  const cols: Array<{ name: string }> = await ds.query(`PRAGMA table_info("devices")`);
  const colNames = new Set(cols.map((c) => c.name));
  for (const required of ['id', 'tower_id', 'holding_registers', 'connection_status']) {
    if (!colNames.has(required)) {
      throw new Error(`Incompatible legacy database: devices.${required} missing`);
    }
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
    database: backupFilePath,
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
