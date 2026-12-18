import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { buildSqliteTypeOrmOptions } from './sqlite-config';
import { buildPostgresTypeOrmOptions, isPostgresUrl } from './postgres-config';

export type DatabaseKind = 'sqlite' | 'postgres';

function isTestRun(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    process.env.MQTT_TEST_ISOLATED === 'true' ||
    Boolean(process.env.JEST_WORKER_ID)
  );
}

/**
 * Chooses the database:
 * - test runs always use SQLite (in-memory or a temp path), so tests never touch a real Postgres;
 * - otherwise a postgres:// or postgresql:// DATABASE_URL selects PostgreSQL;
 * - otherwise the SQLite development database (SQLITE_DB_PATH) is used.
 */
export function resolveDatabaseKind(): DatabaseKind {
  if (isTestRun()) return 'sqlite';
  const url = (process.env.DATABASE_URL || '').trim();
  if (!url) return 'sqlite';
  if (isPostgresUrl(url)) return 'postgres';
  throw new Error('DATABASE_URL is set but is not a postgres:// or postgresql:// URL');
}

export function buildTypeOrmOptions(entities: Function[]): TypeOrmModuleOptions {
  return resolveDatabaseKind() === 'postgres'
    ? buildPostgresTypeOrmOptions(entities)
    : buildSqliteTypeOrmOptions(entities);
}

/** For SQLite-only scripts: stop before they write to SQLite while the app is configured for Postgres. */
export function assertSqliteOnlyScript(scriptName: string): void {
  if (isPostgresUrl(process.env.DATABASE_URL)) {
    throw new Error(
      `${scriptName} works only on the SQLite development database, but DATABASE_URL points at PostgreSQL. ` +
        'Unset DATABASE_URL to run it against SQLite.',
    );
  }
}
