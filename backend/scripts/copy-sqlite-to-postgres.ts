/**
 * Copies every row from the SQLite development database into an empty, migrated PostgreSQL database.
 *
 *   npm run pg:copy-from-sqlite              dry run: checks only, writes nothing
 *   npm run pg:copy-from-sqlite -- --execute backs up the SQLite file, then copies in one transaction
 *
 * Options: --source <path> (default SQLITE_DB_PATH or saark_bms.sqlite).
 *
 * Safety rules:
 * - SQLite is opened read-only. Before copying, a consistent backup (VACUUM INTO) is written next to it.
 * - Postgres must already have every migration applied and must contain no rows in any app table,
 *   so nothing is overwritten. If the app was started against Postgres first, its boot seed created rows;
 *   use a fresh database then.
 * - Ids, timestamps and relationships are preserved exactly; the copy runs in a single transaction and
 *   row counts are verified before it commits.
 * - Output names tables and counts only, never row values.
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource, DataSourceOptions, EntityManager, EntityMetadata } from 'typeorm';
import { ColumnMetadata } from 'typeorm/metadata/ColumnMetadata';
import { buildPostgresTypeOrmOptions, isPostgresUrl } from '../src/database/postgres-config';
import { APP_ENTITIES } from '../src/database/entities';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sqlite3 = require('sqlite3');

type Row = Record<string, unknown>;

const argv = process.argv.slice(2);
const EXECUTE = argv.includes('--execute');
const sourceIdx = argv.indexOf('--source');
const SOURCE = path.resolve(
  sourceIdx >= 0 && argv[sourceIdx + 1] ? argv[sourceIdx + 1] : process.env.SQLITE_DB_PATH || 'saark_bms.sqlite',
);
/** SQLite bookkeeping tables that have no Postgres equivalent to copy into. */
const IGNORED_SQLITE_TABLES = new Set(['migrations', 'typeorm_metadata', 'query-result-cache']);

// ---------- SQLite (read-only, plain driver) ----------

function openSqlite(file: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(file, sqlite3.OPEN_READONLY, (err: Error | null) => (err ? reject(err) : resolve(db)));
  });
}
function sqliteAll<T = Row>(db: any, sql: string): Promise<T[]> {
  return new Promise((resolve, reject) => db.all(sql, (err: Error | null, rows: T[]) => (err ? reject(err) : resolve(rows))));
}
function sqliteRun(db: any, sql: string): Promise<void> {
  return new Promise((resolve, reject) => db.run(sql, (err: Error | null) => (err ? reject(err) : resolve())));
}
function sqliteClose(db: any): Promise<void> {
  return new Promise((resolve) => db.close(() => resolve()));
}
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

// ---------- Value conversion (mirrors TypeORM's SQLite hydration) ----------

/** TypeORM stores SQLite datetimes as UTC "YYYY-MM-DD HH:MM:SS.SSS" without a zone; read them as UTC. */
function toDate(value: unknown): Date | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  let s = String(value);
  if (/^\d\d\d\d-\d\d-\d\d \d\d:\d\d/.test(s)) s = s.replace(' ', 'T');
  if (/^\d\d\d\d-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d\d\d)?)?$/.test(s)) s += 'Z';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? 'invalid' : d;
}
function toBool(value: unknown): boolean | null | 'invalid' {
  if (value === null || value === undefined) return null;
  if (value === 1 || value === '1' || value === true || value === 'true') return true;
  if (value === 0 || value === '0' || value === false || value === 'false') return false;
  return 'invalid';
}
function toNumber(value: unknown): number | null | 'invalid' {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 'invalid';
}

interface TablePlan {
  metadata: EntityMetadata;
  table: string;
  /** Columns copied: Postgres column metadata keyed by database name, present in both databases. */
  columns: ColumnMetadata[];
  rows: unknown[][];
  sourceCount: number;
}

async function main() {
  if (!isPostgresUrl(process.env.DATABASE_URL)) {
    throw new Error('DATABASE_URL must be a postgres:// URL (check backend/.env)');
  }
  if (!fs.existsSync(SOURCE)) throw new Error(`SQLite source not found: ${SOURCE}`);

  console.log(`Mode: ${EXECUTE ? 'EXECUTE (copy)' : 'DRY RUN (no writes)'}`);
  console.log(`SQLite source: ${path.basename(SOURCE)}`);

  const problems: string[] = [];
  const notes: string[] = [];

  const pg = new DataSource(buildPostgresTypeOrmOptions(APP_ENTITIES) as DataSourceOptions);
  await pg.initialize();
  const lite = await openSqlite(SOURCE);
  const runner = pg.createQueryRunner();

  try {
    // 1. Postgres schema must be fully migrated.
    if (await pg.showMigrations()) {
      problems.push('Postgres has pending migrations. Run `npm run pg:migration:run` first.');
    }

    // 2. Map SQLite tables to entities.
    const sqliteTables = (
      await sqliteAll<{ name: string }>(lite, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    ).map((t) => t.name);
    const metas = pg.entityMetadatas.filter((m) => m.tableType !== 'view');
    const metaByTable = new Map(metas.map((m) => [m.tableName, m]));
    for (const t of sqliteTables) {
      if (!metaByTable.has(t) && !IGNORED_SQLITE_TABLES.has(t)) {
        problems.push(`SQLite table "${t}" has no entity; its rows would not be copied.`);
      }
    }

    // 3. Read and convert rows per entity table.
    const plans: TablePlan[] = [];
    const idsByTable = new Map<string, Map<string, Set<string>>>();
    for (const meta of metas) {
      const table = meta.tableName;
      const pgHasTable = await runner.hasTable(table);
      if (!pgHasTable) {
        problems.push(`Postgres table "${table}" is missing (migrations not applied?).`);
        continue;
      }
      if (!sqliteTables.includes(table)) {
        notes.push(`${table}: not present in SQLite, nothing to copy.`);
        plans.push({ metadata: meta, table, columns: [], rows: [], sourceCount: 0 });
        continue;
      }
      const sourceCols = new Set(
        (await sqliteAll<{ name: string }>(lite, `PRAGMA table_info(${q(table)})`)).map((c) => c.name),
      );
      const pgCols = meta.columns.filter((c) => !c.isVirtual);
      const copied = pgCols.filter((c) => sourceCols.has(c.databaseName));
      for (const c of pgCols) {
        if (sourceCols.has(c.databaseName)) continue;
        const hasDefault = c.default !== undefined || c.isNullable || c.isCreateDate || c.isUpdateDate;
        if (hasDefault) notes.push(`${table}.${c.databaseName}: not in SQLite; Postgres default/NULL applies.`);
        else problems.push(`${table}.${c.databaseName}: required in Postgres but missing in SQLite.`);
      }
      for (const name of sourceCols) {
        if (!pgCols.some((c) => c.databaseName === name)) {
          problems.push(`${table}.${name}: exists in SQLite but not in the entity; its data would be lost.`);
        }
      }

      const raw = copied.length
        ? await sqliteAll<Row>(lite, `SELECT ${copied.map((c) => q(c.databaseName)).join(', ')} FROM ${q(table)}`)
        : [];
      let invalid = 0;
      const rows = raw.map((r) =>
        copied.map((c) => {
          const v = r[c.databaseName];
          const type = pg.driver.normalizeType(c);
          let out: unknown = v;
          if (type === 'timestamp with time zone' || type === 'timestamptz') out = toDate(v);
          else if (type === 'boolean') out = toBool(v);
          else if (['integer', 'int', 'smallint', 'bigint', 'double precision', 'real', 'numeric'].includes(type)) out = toNumber(v);
          else if (v !== null && v !== undefined && typeof v !== 'string') out = String(v);
          if (out === 'invalid') {
            invalid++;
            return null;
          }
          return out;
        }),
      );
      if (invalid) problems.push(`${table}: ${invalid} value(s) cannot be converted to their Postgres column type.`);

      // Remember ids for the foreign-key check.
      const idCols = new Map<string, Set<string>>();
      copied.forEach((c, i) => {
        if (c.isPrimary || c.referencedColumn || meta.foreignKeys.some((fk) => fk.columnNames.includes(c.databaseName))) {
          idCols.set(c.databaseName, new Set(rows.map((r) => r[i]).filter((x) => x !== null && x !== undefined).map(String)));
        }
      });
      idsByTable.set(table, idCols);
      plans.push({ metadata: meta, table, columns: copied, rows, sourceCount: raw.length });
    }

    // 4. Foreign keys must point at copied rows (Postgres enforces them; SQLite may not have).
    for (const plan of plans) {
      for (const fk of plan.metadata.foreignKeys) {
        if (fk.columnNames.length !== 1) continue;
        const col = fk.columnNames[0];
        const refTable = fk.referencedEntityMetadata.tableName;
        const refCol = fk.referencedColumnNames[0];
        const refIds = idsByTable.get(refTable)?.get(refCol) ?? new Set<string>();
        const idx = plan.columns.findIndex((c) => c.databaseName === col);
        if (idx < 0) continue;
        const orphans = plan.rows.filter((r) => r[idx] !== null && r[idx] !== undefined && !refIds.has(String(r[idx]))).length;
        if (orphans) problems.push(`${plan.table}.${col}: ${orphans} row(s) reference a missing ${refTable} row.`);
      }
    }

    // 5. Target must be empty.
    for (const plan of plans) {
      const [{ count }] = await pg.query(`SELECT COUNT(*)::int AS count FROM ${q(plan.table)}`);
      if (count > 0) problems.push(`Postgres table "${plan.table}" already has ${count} row(s); the copy needs an empty database.`);
    }

    // 6. Order tables parents-first; order self-referencing rows parents-first.
    const ordered = orderByForeignKeys(plans);
    for (const plan of ordered) orderSelfReferences(plan);

    console.log('\nTable                               Rows');
    for (const plan of ordered) console.log(`${plan.table.padEnd(36)}${plan.sourceCount}`);
    if (notes.length) {
      console.log('\nNotes:');
      notes.forEach((n) => console.log(`  - ${n}`));
    }
    if (problems.length) {
      console.log('\nProblems (nothing was copied):');
      problems.forEach((p) => console.log(`  - ${p}`));
      process.exitCode = 1;
      return;
    }
    if (!EXECUTE) {
      console.log('\nDry run passed. Re-run with --execute to back up SQLite and copy.');
      return;
    }

    // 7. Back up SQLite, then copy in one transaction and verify counts before commit.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = `${SOURCE}.${stamp}.pre-postgres-copy.bak`;
    await sqliteRun(lite, `VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    console.log(`\nSQLite backup written: ${path.basename(backup)}`);

    await pg.transaction(async (m) => {
      for (const plan of ordered) await insertRows(m, plan);
      for (const plan of ordered) {
        const [{ count }] = await m.query(`SELECT COUNT(*)::int AS count FROM ${q(plan.table)}`);
        if (count !== plan.sourceCount) {
          throw new Error(`Row count mismatch in ${plan.table}: expected ${plan.sourceCount}, got ${count}. Rolled back.`);
        }
      }
    });
    const total = ordered.reduce((s, p) => s + p.sourceCount, 0);
    console.log(`Copied ${total} row(s) across ${ordered.length} table(s); counts verified.`);
  } finally {
    await runner.release();
    await sqliteClose(lite);
    await pg.destroy();
  }
}

function orderByForeignKeys(plans: TablePlan[]): TablePlan[] {
  const byTable = new Map(plans.map((p) => [p.table, p]));
  const done = new Set<string>();
  const out: TablePlan[] = [];
  const visit = (p: TablePlan, stack: Set<string>) => {
    if (done.has(p.table)) return;
    if (stack.has(p.table)) throw new Error(`Foreign-key cycle involving ${p.table}`);
    stack.add(p.table);
    for (const fk of p.metadata.foreignKeys) {
      const ref = byTable.get(fk.referencedEntityMetadata.tableName);
      if (ref && ref.table !== p.table) visit(ref, stack);
    }
    stack.delete(p.table);
    done.add(p.table);
    out.push(p);
  };
  plans.forEach((p) => visit(p, new Set()));
  return out;
}

function orderSelfReferences(plan: TablePlan): void {
  const selfFks = plan.metadata.foreignKeys.filter((fk) => fk.referencedEntityMetadata.tableName === plan.table);
  if (!selfFks.length || plan.rows.length < 2) return;
  const pkIdx = plan.columns.findIndex((c) => c.isPrimary);
  const fkIdx = selfFks.map((fk) => plan.columns.findIndex((c) => c.databaseName === fk.columnNames[0])).filter((i) => i >= 0);
  const placed = new Set<string>();
  const remaining = [...plan.rows];
  const out: unknown[][] = [];
  while (remaining.length) {
    const before = remaining.length;
    for (let i = 0; i < remaining.length; ) {
      const r = remaining[i];
      const ready = fkIdx.every((j) => r[j] === null || r[j] === undefined || r[j] === r[pkIdx] || placed.has(String(r[j])));
      if (ready) {
        out.push(r);
        placed.add(String(r[pkIdx]));
        remaining.splice(i, 1);
      } else i++;
    }
    if (remaining.length === before) throw new Error(`Self-reference cycle in ${plan.table}`);
  }
  plan.rows = out;
}

async function insertRows(m: EntityManager, plan: TablePlan): Promise<void> {
  if (!plan.rows.length) return;
  const cols = plan.columns.map((c) => q(c.databaseName)).join(', ');
  const perChunk = Math.max(1, Math.floor(30000 / plan.columns.length));
  for (let start = 0; start < plan.rows.length; start += perChunk) {
    const chunk = plan.rows.slice(start, start + perChunk);
    const params: unknown[] = [];
    const values = chunk
      .map((r) => `(${r.map((v) => { params.push(v); return `$${params.length}`; }).join(', ')})`)
      .join(', ');
    await m.query(`INSERT INTO ${q(plan.table)} (${cols}) VALUES ${values}`, params);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
