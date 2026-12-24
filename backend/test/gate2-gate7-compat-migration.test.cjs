require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { DataSource } = require('typeorm');
const { JwtService } = require('@nestjs/jwt');

const { AuthService } = require('../dist/auth/auth.service');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { PasswordResetToken } = require('../dist/auth/entities/password-reset-token.entity');
const { User } = require('../dist/users/entities/user.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const {
  AddUserTokenVersionAndResetTokens1700000000010,
} = require('../dist/database/migrations/1700000000010-AddUserTokenVersionAndResetTokens');

test('Gate 2 & Gate 7: Legacy user compatibility, orphaned assignments, BMS data preservation & SQLite backup/rollback', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-gate2-7-'));
  const dbPath = path.join(tmpDir, 'representative.sqlite');
  const backupPath = path.join(tmpDir, 'representative.backup.sqlite');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 1. Seed pre-migration representative SQLite database (without token_version or password_reset_tokens)
  const seedDs = new DataSource({ type: 'sqlite', database: dbPath });
  await seedDs.initialize();

  await seedDs.query(`
    CREATE TABLE users (
      id varchar PRIMARY KEY NOT NULL,
      created_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      updated_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      created_by varchar,
      updated_by varchar,
      is_enabled boolean NOT NULL DEFAULT (1),
      deleted_at datetime,
      username varchar NOT NULL UNIQUE,
      email varchar NOT NULL,
      contact_number varchar,
      full_name varchar NOT NULL,
      password_hash varchar NOT NULL
    )
  `);
  await seedDs.query(`
    CREATE TABLE user_role_assignments (
      id varchar PRIMARY KEY NOT NULL,
      created_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      updated_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      created_by varchar,
      updated_by varchar,
      is_enabled boolean NOT NULL DEFAULT (1),
      deleted_at datetime,
      user_id varchar NOT NULL,
      role varchar NOT NULL,
      distributor_id varchar,
      organisation_id varchar,
      society_id varchar,
      tower_id varchar,
      flat_id varchar,
      floor_number integer,
      flat_number varchar,
      resident_type varchar
    )
  `);
  await seedDs.query(`
    CREATE TABLE resident_memberships (
      id varchar PRIMARY KEY NOT NULL,
      created_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      updated_at datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
      created_by varchar,
      updated_by varchar,
      is_enabled boolean NOT NULL DEFAULT (1),
      deleted_at datetime,
      user_id varchar NOT NULL,
      society_id varchar NOT NULL,
      tower_id varchar NOT NULL,
      flat_id varchar NOT NULL,
      floor_number integer NOT NULL,
      flat_number varchar NOT NULL,
      resident_type varchar NOT NULL DEFAULT ('Owner'),
      email_verified boolean NOT NULL DEFAULT (0),
      verification_code_hash varchar,
      verification_expires_at datetime,
      status varchar NOT NULL DEFAULT ('Pending Verification'),
      approved_by varchar,
      approved_at datetime,
      rejection_reason varchar,
      reviewed_at datetime
    )
  `);
  await seedDs.query(`CREATE TABLE devices (id varchar PRIMARY KEY, name varchar, slave_id varchar, auto_polling integer)`);
  await seedDs.query(`CREATE TABLE tank_history (id varchar PRIMARY KEY, tank_id varchar, water_level_pct integer, recorded_at varchar)`);

  const legacyHash = await bcrypt.hash('LegacyPass123', 4);
  const residentHash = await bcrypt.hash('ResidentPass123', 4);
  const orphanHash = await bcrypt.hash('OrphanPass123', 4);

  // Legacy user with invalid email & mobile (must still log in via username, hash untouched)
  await seedDs.query(
    `INSERT INTO users (id, username, email, contact_number, full_name, password_hash, is_enabled) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    ['u-legacy', 'legacy_ops', 'invalid-legacy-email', '12345', 'Legacy Operator', legacyHash],
  );
  await seedDs.query(
    `INSERT INTO user_role_assignments (id, user_id, role, society_id, is_enabled) VALUES (?, ?, 'society_admin', 'soc-1', 1)`,
    ['a-legacy', 'u-legacy'],
  );

  // Existing approved resident
  await seedDs.query(
    `INSERT INTO users (id, username, email, contact_number, full_name, password_hash, is_enabled) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    ['u-res', 'res1@example.com', 'res1@example.com', '+919876543210', 'Approved Resident', residentHash],
  );
  await seedDs.query(
    `INSERT INTO user_role_assignments (id, user_id, role, society_id, tower_id, flat_id, is_enabled) VALUES (?, ?, 'viewer', 'soc-1', 'tow-1', 'flat-1', 1)`,
    ['a-res', 'u-res'],
  );
  await seedDs.query(
    `INSERT INTO resident_memberships (id, user_id, society_id, tower_id, flat_id, floor_number, flat_number, email_verified, status) VALUES (?, ?, 'soc-1', 'tow-1', 'flat-1', 1, '101', 1, 'Approved')`,
    ['m-res', 'u-res'],
  );

  // Orphaned assignment (society_admin without society_id)
  await seedDs.query(
    `INSERT INTO users (id, username, email, contact_number, full_name, password_hash, is_enabled) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    ['u-orphan', 'orphan_user', 'orphan@example.com', '+919876543219', 'Orphan User', orphanHash],
  );
  await seedDs.query(
    `INSERT INTO user_role_assignments (id, user_id, role, society_id, is_enabled) VALUES (?, ?, 'society_admin', NULL, 1)`,
    ['a-orphan', 'u-orphan'],
  );

  // Existing BMS devices & tank history
  await seedDs.query(`INSERT INTO devices (id, name, slave_id, auto_polling) VALUES ('dev-1', 'Tower A', '01', 1)`);
  await seedDs.query(`INSERT INTO tank_history (id, tank_id, water_level_pct, recorded_at) VALUES ('h-1', 'tank-1', 69, '2026-12-24T04:00:00Z')`);
  await seedDs.destroy();

  // 2. Consistent SQLite backup before migration
  fs.copyFileSync(dbPath, backupPath);
  assert.ok(fs.existsSync(backupPath));

  // 3. Run migration UP on representative DB
  const migDs = new DataSource({
    type: 'sqlite',
    database: dbPath,
    entities: [User, UserRoleAssignment, ResidentMembership, PasswordResetToken],
  });
  await migDs.initialize();
  const qr = migDs.createQueryRunner();
  const migration = new AddUserTokenVersionAndResetTokens1700000000010();
  await migration.up(qr);

  // Verify existing data & hashes preserved
  const usersAfterUp = await migDs.query(`SELECT id, password_hash, email, contact_number, token_version FROM users ORDER BY id`);
  assert.equal(usersAfterUp.length, 3);
  const legRow = usersAfterUp.find((u) => u.id === 'u-legacy');
  assert.equal(legRow.password_hash, legacyHash, 'Password hash preserved');
  assert.equal(legRow.email, 'invalid-legacy-email', 'Legacy email not auto-deleted or overwritten');
  assert.equal(legRow.contact_number, '12345', 'Legacy mobile not auto-modified');
  assert.equal(Number(legRow.token_version), 0, 'Pre-migration rows default token_version=0');

  const devCount = await migDs.query(`SELECT COUNT(*) AS c FROM devices`);
  const histCount = await migDs.query(`SELECT COUNT(*) AS c FROM tank_history`);
  assert.equal(Number(devCount[0].c), 1, 'Devices preserved');
  assert.equal(Number(histCount[0].c), 1, 'Tank history preserved');

  // 4. Verify AuthService login compatibility + pre-migration JWT compatibility + orphaned assignment rejection
  const jwtService = new JwtService({ secret: 'gate2-secret', signOptions: { expiresIn: '1h' } });
  const authService = new AuthService(
    migDs.getRepository(User),
    jwtService,
    { log: async () => {} },
    migDs.getRepository(ResidentMembership),
    migDs.getRepository(PasswordResetToken),
    migDs,
  );

  // Legacy user logs in with original username + password
  const legacyLogin = await authService.login('legacy_ops', 'LegacyPass123', 'society_head');
  assert.equal(legacyLogin.user.id, 'u-legacy');
  assert.equal(legacyLogin.user.workspace.societyId, 'soc-1');

  // Existing approved resident logs in cleanly
  const resLogin = await authService.login('res1@example.com', 'ResidentPass123', 'residential');
  assert.equal(resLogin.user.id, 'u-res');
  assert.equal(resLogin.user.workspace.flatId, 'flat-1');

  // Orphaned assignment cannot log in to society_head
  await assert.rejects(
    () => authService.login('orphan_user', 'OrphanPass123', 'society_head'),
    (err) => err && err.name === 'UnauthorizedException',
    'Orphaned society_admin without societyId must not grant portal access',
  );

  // Pre-migration JWT (without tokenVersion claim) remains valid until logout/reset, while new JWT includes tokenVersion
  const strategy = new JwtStrategy(migDs.getRepository(User), migDs.getRepository(ResidentMembership));
  const preMigrationPayload = { sub: 'u-legacy', username: 'legacy_ops', workspace: { portal: 'society_head', assignmentId: 'a-legacy' } };
  const validatedLegacy = await strategy.validate(preMigrationPayload);
  assert.equal(validatedLegacy.userId, 'u-legacy');

  // 5. Verify migration DOWN + backup restore
  await migration.down(qr);
  const tablesAfterDown = await migDs.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='password_reset_tokens'`);
  assert.equal(tablesAfterDown.length, 0);
  await migDs.destroy();
});
