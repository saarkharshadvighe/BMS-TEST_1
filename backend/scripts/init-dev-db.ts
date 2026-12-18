import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { BuilderSocietyFoundation1710000000000 } from '../src/database/migrations/1710000000000-BuilderSocietyFoundation';
import { InvitationBuilderScope1710000001000 } from '../src/database/migrations/1710000001000-InvitationBuilderScope';
import { InvitationState1710000002000 } from '../src/database/migrations/1710000002000-InvitationState';
import { StaffAndProjectHandoverFoundation1710000003000 } from '../src/database/migrations/1710000003000-StaffAndProjectHandoverFoundation';
import { OperationsAndInvitationScopeFoundation1710000004000 } from '../src/database/migrations/1710000004000-OperationsAndInvitationScopeFoundation';
import { User } from '../src/users/entities/user.entity';
import { UserRoleAssignment } from '../src/users/entities/user-role-assignment.entity';
import { RoleName } from '../src/common/enums/role.enum';
import { assertSqliteOnlyScript } from '../src/database/database-config';

assertSqliteOnlyScript('npm run db:init');

/**
 * Fresh local development database initialiser.
 *
 * The application runs with `synchronize: false` and the foundation migrations
 * only alter an existing schema, so a brand-new clone has no way to create its
 * tables. This script builds the current schema from the registered entities
 * in a NEW or EMPTY SQLite file, runs the (idempotent) foundation migrations so
 * they are recorded, and adds the indexes those migrations create only when
 * they create a table themselves. The result matches the schema of an
 * existing, fully migrated development database.
 *
 * Safety rules:
 * - Refuses to run when NODE_ENV=production.
 * - Refuses to touch any database file that already contains tables, so an
 *   existing development database can never be reset or overwritten.
 * - Never contains or prints a password. The optional first Super Admin is
 *   created only from DEV_SUPERADMIN_* environment variables set locally.
 */

const MARKER = 'dev-db-init';
const database = path.resolve(process.env.SQLITE_DB_PATH || 'saark_bms.sqlite');
const migrations = [
  BuilderSocietyFoundation1710000000000,
  InvitationBuilderScope1710000001000,
  InvitationState1710000002000,
  StaffAndProjectHandoverFoundation1710000003000,
  OperationsAndInvitationScopeFoundation1710000004000,
];

// Indexes the foundation migrations add only when they create the table
// themselves; the entity-built schema already has the tables, so add them here.
const migrationIndexes: Array<[string, string, string[]]> = [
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

async function existingTableCount(): Promise<number> {
  if (!fs.existsSync(database) || fs.statSync(database).size === 0) return 0;
  const probe = new DataSource({ type: 'sqlite', database, synchronize: false });
  await probe.initialize();
  try {
    const rows = await probe.query(
      `SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
    );
    return Number(rows[0]?.count ?? 0);
  } finally {
    await probe.destroy();
  }
}

async function createSuperAdmin(source: DataSource) {
  const email = process.env.DEV_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.DEV_SUPERADMIN_PASSWORD;
  if (!email && !password) {
    console.log('No DEV_SUPERADMIN_EMAIL/DEV_SUPERADMIN_PASSWORD set; no Super Admin was created.');
    return;
  }
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('DEV_SUPERADMIN_EMAIL must be a valid email address');
  if (!password || password.length < 12) throw new Error('DEV_SUPERADMIN_PASSWORD must be at least 12 characters');
  const username = (process.env.DEV_SUPERADMIN_USERNAME || email.split('@')[0]).trim();

  await source.transaction(async (manager) => {
    const users = manager.getRepository(User);
    const user = await users.save(users.create({
      fullName: process.env.DEV_SUPERADMIN_NAME?.trim() || 'Development Super Admin',
      email,
      username,
      passwordHash: await bcrypt.hash(password, 10),
      isEnabled: true,
      createdBy: MARKER,
      updatedBy: MARKER,
    }));
    const assignments = manager.getRepository(UserRoleAssignment);
    await assignments.save(assignments.create({
      userId: user.id,
      role: RoleName.SUPER_ADMIN,
      createdBy: MARKER,
      updatedBy: MARKER,
    }));
  });
  console.log('Created the development Super Admin account (credentials were taken from the environment and not printed).');
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('db:init is for local development only and refuses NODE_ENV=production');
  const tables = await existingTableCount();
  if (tables > 0) {
    throw new Error(`Refusing to initialise ${database}: it already contains ${tables} table(s). db:init only creates NEW databases; use "npm run migration:foundation" for an existing one.`);
  }
  fs.mkdirSync(path.dirname(database), { recursive: true });

  const source = new DataSource({
    type: 'sqlite',
    database,
    entities: [path.join(__dirname, '..', 'src', '**', '*.entity.{ts,js}')],
    migrations,
    synchronize: false,
  });
  await source.initialize();
  try {
    await source.synchronize();
    // The foundation migrations are idempotent: on the entity-built schema they
    // skip existing columns, add missing role rows and record themselves.
    await source.runMigrations({ transaction: 'all' });
    for (const [name, table, columns] of migrationIndexes) {
      await source.query(`CREATE INDEX IF NOT EXISTS "${name}" ON "${table}" (${columns.map((c) => `"${c}"`).join(', ')})`);
    }
    const recorded = await source.query(`SELECT COUNT(*) AS count FROM migrations`);
    console.log(`Created schema in ${database}; applied ${Number(recorded[0]?.count ?? 0)} foundation migration(s).`);
    await createSuperAdmin(source);
  } finally {
    await source.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
