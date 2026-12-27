import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { AddDesiredRegisters1700000000001 } from './migrations/1700000000001-AddDesiredRegisters';
import { AddCommitBoundaryColumns1700000000002 } from './migrations/1700000000002-AddCommitBoundaryColumns';
import { AddWriteCommandsTable1700000000003 } from './migrations/1700000000003-AddWriteCommandsTable';
import { AddPerSlaveTimingColumns1700000000004 } from './migrations/1700000000004-AddPerSlaveTimingColumns';
import { AddDeviceRecoveryFreshnessConfig1700000000005 } from './migrations/1700000000005-AddDeviceRecoveryFreshnessConfig';
import { AddRemainingDeviceTimingColumns1700000000006 } from './migrations/1700000000006-AddRemainingDeviceTimingColumns';
import { AddTankHistoryAndValidationTables1700000000007 } from './migrations/1700000000007-AddTankHistoryAndValidationTables';
import { AddLearningProfilesAndMinuteBucket1700000000008 } from './migrations/1700000000008-AddLearningProfilesAndMinuteBucket';
import { AddBrokerAutoConnectEnabled1700000000009 } from './migrations/1700000000009-AddBrokerAutoConnectEnabled';
import { AddUserTokenVersionAndResetTokens1700000000010 } from './migrations/1700000000010-AddUserTokenVersionAndResetTokens';
import { AddAdminRegisterHistory1700000000011 } from './migrations/1700000000011-AddAdminRegisterHistory';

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

  return {
    type: 'sqlite',
    database: dbPath,
    entities,
    synchronize,
    dropSchema: false,
    migrations: [
      AddDesiredRegisters1700000000001,
      AddCommitBoundaryColumns1700000000002,
      AddWriteCommandsTable1700000000003,
      AddPerSlaveTimingColumns1700000000004,
      AddDeviceRecoveryFreshnessConfig1700000000005,
      AddRemainingDeviceTimingColumns1700000000006,
      AddTankHistoryAndValidationTables1700000000007,
      AddLearningProfilesAndMinuteBucket1700000000008,
      AddBrokerAutoConnectEnabled1700000000009,
      AddUserTokenVersionAndResetTokens1700000000010,
      AddAdminRegisterHistory1700000000011,
    ],
    migrationsRun: process.env.DB_RUN_MIGRATIONS === 'true',
  };
}
