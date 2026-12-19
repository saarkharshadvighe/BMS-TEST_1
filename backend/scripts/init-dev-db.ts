import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { migrate, migrations, entities } from '../src/database/migration-registry';
import { User } from '../src/users/entities/user.entity';
import { UserRoleAssignment } from '../src/users/entities/user-role-assignment.entity';
import { RoleName } from '../src/common/enums/role.enum';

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
    entities,
    migrations,
    synchronize: false,
  });
  await source.initialize();
  try {
    await migrate(source, true);
    const recorded = await source.query(`SELECT COUNT(*) AS count FROM migrations`);
    console.log(`Created schema in ${database}; applied ${Number(recorded[0]?.count ?? 0)} foundation migration(s).`);
    await createSuperAdmin(source);
  } finally {
    await source.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message.split(' -- PARAMETERS:')[0] : 'Initialization failed');
  process.exitCode = 1;
});
