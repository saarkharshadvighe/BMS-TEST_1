import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { BuilderSocietyFoundation1710000000000 } from '../src/database/migrations/1710000000000-BuilderSocietyFoundation';
import { InvitationBuilderScope1710000001000 } from '../src/database/migrations/1710000001000-InvitationBuilderScope';
import { InvitationState1710000002000 } from '../src/database/migrations/1710000002000-InvitationState';
import { StaffAndProjectHandoverFoundation1710000003000 } from '../src/database/migrations/1710000003000-StaffAndProjectHandoverFoundation';
import { OperationsAndInvitationScopeFoundation1710000004000 } from '../src/database/migrations/1710000004000-OperationsAndInvitationScopeFoundation';
import { AddUserFirebaseUid1710000005000 } from '../src/database/migrations/1710000005000-AddUserFirebaseUid';
import { AddWriteCommandsTable1700000000003 } from '../src/database/migrations/1700000000003-AddWriteCommandsTable';
import { AddPerSlaveTimingColumns1700000000004 } from '../src/database/migrations/1700000000004-AddPerSlaveTimingColumns';
import { AddDeviceRecoveryFreshnessConfig1700000000005 } from '../src/database/migrations/1700000000005-AddDeviceRecoveryFreshnessConfig';
import { AddRemainingDeviceTimingColumns1700000000006 } from '../src/database/migrations/1700000000006-AddRemainingDeviceTimingColumns';
import { ResidentModule1710000010000 } from '../src/database/migrations/1710000010000-ResidentModule';
import { assertSqliteOnlyScript } from '../src/database/database-config';

assertSqliteOnlyScript('npm run migration:foundation');

const database = process.env.SQLITE_DB_PATH || 'saark_bms.sqlite';
const dataSource = new DataSource({ type: 'sqlite', database, migrations: [BuilderSocietyFoundation1710000000000, InvitationBuilderScope1710000001000, InvitationState1710000002000, StaffAndProjectHandoverFoundation1710000003000, OperationsAndInvitationScopeFoundation1710000004000, AddUserFirebaseUid1710000005000, AddWriteCommandsTable1700000000003, AddPerSlaveTimingColumns1700000000004, AddDeviceRecoveryFreshnessConfig1700000000005, AddRemainingDeviceTimingColumns1700000000006, ResidentModule1710000010000], synchronize: false });

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_MIGRATION !== 'true') throw new Error('Migration refuses production without explicit ALLOW_PRODUCTION_MIGRATION=true');
  await dataSource.initialize();
  try {
    if (process.argv.includes('--revert')) {
      await dataSource.undoLastMigration({ transaction: 'all' });
      console.log('Reverted the last migration.');
    } else {
      const migrations = await dataSource.runMigrations({ transaction: 'all' });
      console.log(`Applied ${migrations.length} migration(s).`);
    }
  } finally { await dataSource.destroy(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
