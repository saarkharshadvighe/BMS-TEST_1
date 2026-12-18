import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { Builder } from '../builders/entities/builder.entity';
import { AddDesiredRegisters1700000000001 } from './migrations/1700000000001-AddDesiredRegisters';
import { AddCommitBoundaryColumns1700000000002 } from './migrations/1700000000002-AddCommitBoundaryColumns';

export function buildSqliteTypeOrmOptions(entities: Function[]): TypeOrmModuleOptions {
  const isProd = process.env.NODE_ENV === 'production';
  const isTest =
    process.env.NODE_ENV === 'test' ||
    process.env.MQTT_TEST_ISOLATED === 'true' ||
    Boolean(process.env.JEST_WORKER_ID);

  const dbPath = process.env.SQLITE_DB_PATH || (isTest ? ':memory:' : 'saark_bms.sqlite');
  if (
    isTest &&
    (dbPath === 'saark_bms.sqlite' ||
      dbPath.endsWith('/saark_bms.sqlite') ||
      dbPath.endsWith('\\saark_bms.sqlite'))
  ) {
    throw new Error(
      'Blocked production SQLite database in test isolation mode; set SQLITE_DB_PATH=:memory: or a temp path',
    );
  }

  if (isProd && process.env.DB_ALLOW_DEV_SYNC === 'true') {
    throw new Error('DB_ALLOW_DEV_SYNC=true is forbidden when NODE_ENV=production');
  }

  const synchronize = isProd
    ? false
    : isTest || process.env.DB_ALLOW_DEV_SYNC === 'true';

  const resolvedEntities =
    entities.some((e) => e?.name === 'Society') &&
    !entities.some((e) => e?.name === 'Builder')
      ? [...entities, Builder]
      : entities;

  return {
    type: 'sqlite',
    database: dbPath,
    entities: resolvedEntities,
    synchronize,
    dropSchema: false,
    migrations: [AddDesiredRegisters1700000000001, AddCommitBoundaryColumns1700000000002],
    migrationsRun: process.env.DB_RUN_MIGRATIONS === 'true',
  };
}
