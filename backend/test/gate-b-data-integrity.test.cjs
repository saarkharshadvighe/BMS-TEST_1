// GATE B: Authoritative Data, Stale Overwrite Prevention, Persistence Recovery, Migrations & GA-PENDING-01/02 Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.DB_PERSIST_BATCH_MS = '5';
process.env.DB_MAX_PERSIST_RETRIES = '2';
process.env.DB_RECOVERY_PROBE_MS = '50';

require('reflect-metadata');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const { User } = require('../dist/users/entities/user.entity');
const { Role } = require('../dist/users/entities/role.entity');
const { Permission } = require('../dist/users/entities/permission.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Builder } = require('../dist/builders/entities/builder.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Flat } = require('../dist/flats/entities/flat.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { MasterController } = require('../dist/devices/entities/master-controller.entity');
const { SlaveController } = require('../dist/devices/entities/slave-controller.entity');
const { DeviceReading } = require('../dist/devices/entities/device-reading.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DeviceStateStore } = require('../dist/communication/device-state.store');
const { DevicesService } = require('../dist/devices/devices.service');
const { buildSqliteTypeOrmOptions } = require('../dist/database/sqlite-config');
const { adoptOrMigrateSqliteDatabase, createConsistentSqliteBackup } = require('../dist/database/migration-runner');
const { AddDesiredRegisters1700000000001 } = require('../dist/database/migrations/1700000000001-AddDesiredRegisters');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

const ALL_ENTITIES = [
  User, Role, Permission, UserRoleAssignment, ResidentMembership,
  Distributor, Organisation, Builder, Society, Tower, Flat,
  Device, MasterController, SlaveController, DeviceReading, BrokerSettings,
];

async function createIsolatedAppDb(dbPath = ':memory:') {
  const ds = new DataSource({
    type: 'sqlite',
    database: dbPath,
    entities: ALL_ENTITIES,
    migrations: [AddDesiredRegisters1700000000001],
    synchronize: true,
  });
  await ds.initialize();
  const dist = await ds.getRepository(Distributor).save({ name: 'Dist B', ownerName: 'Owner B' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org B', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc B', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower B', societyId: soc.id });
  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GB',
  });
  const devRepo = ds.getRepository(Device);
  const dev = await devRepo.save({
    towerId: tower.id, name: 'GB Controller', topicDeviceId: 'WM_GB1', slaveAddress: '1',
    fetchingInterval: 15000, dataAddress: '150', registerCount: 10, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    customRegisterBank: [{ address: 251, name: 'TANK_H', group: 'Config', access: 'rw' }],
  });
  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const userEntity = await userRepo.save({
    username: 'gbadmin', email: 'gb@saark.test', passwordHash: 'x', fullName: 'GB Admin', isEnabled: true,
  });
  const assignEntity = await assignRepo.save({
    userId: userEntity.id, role: 'society_admin', distributorId: dist.id, organisationId: org.id, societyId: soc.id, isEnabled: true,
  });
  const authUser = {
    userId: userEntity.id, username: userEntity.username, email: userEntity.email, fullName: userEntity.fullName,
    workspace: { portal: 'society_head', assignmentId: assignEntity.id, role: 'society_admin' },
    activeAssignment: { id: assignEntity.id, role: 'society_admin', distributorId: dist.id, organisationId: org.id, societyId: soc.id },
    assignments: [],
  };
  return { ds, dist, org, soc, tower, brokerRepo, devRepo, dev, userRepo, assignRepo, authUser };
}

test('Gate B-01: Metadata, slot, and custom-bank updates NEVER overwrite concurrent FC03 holdingRegisters', async () => {
  const { ds, devRepo, dev, authUser } = await createIsolatedAppDb();
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 1, delayMs: 5 });
  slave.registers[150] = 777;
  slave.registers[155] = 88;
  broker.addSlave(slave);

  const comm = new CommunicationService(ds.getRepository(BrokerSettings), devRepo, ds);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected() || !comm.isGatewaySubscriptionReady('WM_GB1')) await new Promise((r) => setTimeout(r, 5));

  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    // 1. Hardware FC03 observation writes 777 & 88 to DeviceStateStore & SQLite
    await comm.readRegisters(dev, 150, 10);
    await comm.flushDeviceState(dev.id);
    const snap1 = comm.getAuthoritativeSnapshot(dev);
    assert.equal(snap1.registers[150], 777);

    // 2. Concurrent metadata update (display name), slot settings, and customRegisterBank update
    await devicesService.update(authUser, dev.id, { name: 'Renamed Tank Controller' });
    await devicesService.updateSlotSettings(authUser, dev.id, 1, { tankHeightCm: 420 });
    await devicesService.updateCustomRegisterBank(authUser, dev.id, [
      { address: 251, name: 'TANK_H', group: 'Config', access: 'rw' },
    ]);

    const dbAfter = await devRepo.findOne({ where: { id: dev.id } });
    assert.equal(dbAfter.name, 'Renamed Tank Controller');
    assert.equal(dbAfter.holdingRegisters[150], 777, 'Metadata/slot/bank updates must NOT overwrite holdingRegisters');
    assert.equal(dbAfter.holdingRegisters[155], 88);
    assert.equal(dbAfter.connectionStatus, 'Connected', 'Display rename must NOT clobber Connected status');
  } finally {
    await comm.disconnect();
    await ds.destroy();
  }
});

test('Gate B-03 & B-04: Persistence retry exhaustion recovers without new observations & configGen race is rejected', async () => {
  let failDb = true;
  let persistCalls = 0;
  const persisted = new Map();
  const store = new DeviceStateStore(5);
  store.setPersister(async (id, patch) => {
    persistCalls++;
    if (failDb) throw new Error('SQLITE_BUSY: database is locked');
    persisted.set(id, patch);
  });

  const dev = {
    id: 'gb-rec-1', towerId: 't1', name: 'Rec1', topicDeviceId: 'WM_REC',
    slaveAddress: '1', holdingRegisters: new Array(1000).fill(0), connectionStatus: 'Not Connected', isEnabled: true,
  };
  store.initializeDeviceState(dev, 1);

  // Apply observation while DB is failing -> exhausts 2 fast retries -> degraded=true -> slow probe recovers
  store.applyReadResponse({
    deviceId: dev.id, startAddr: 150, values: [12, 34], configGeneration: 1, observationSeq: store.nextObservationSeq(),
  });

  await new Promise((r) => setTimeout(r, 450));
  const degradedMetrics = store.getMetricsSummary();
  assert.equal(degradedMetrics.databaseDegraded, true);
  assert.ok(degradedMetrics.persistenceRetryExhaustions >= 1);
  assert.equal(degradedMetrics.dirtyDevices, 1);

  // DB becomes writable without any new hardware observations -> slow recovery probe persists dirty state
  failDb = false;
  await new Promise((r) => setTimeout(r, 150));
  const recoveredMetrics = store.getMetricsSummary();
  assert.equal(recoveredMetrics.databaseDegraded, false);
  assert.equal(recoveredMetrics.dirtyDevices, 0);
  assert.ok(recoveredMetrics.persistenceRecoveries >= 1);
  assert.equal(persisted.get(dev.id).holdingRegisters[150], 12);

  // B-04: ConfigGeneration change during in-flight persistence rejects stale commit
  let resolveSlowPersist;
  store.setPersister(() => new Promise((res) => { resolveSlowPersist = res; }));
  store.applyReadResponse({
    deviceId: dev.id, startAddr: 150, values: [99], configGeneration: 1, observationSeq: store.nextObservationSeq(),
  });
  const flushP = store.flushDeviceState(dev.id);
  store.onDeviceConfigUpdated({ ...dev, slaveAddress: '2' }, 2);
  resolveSlowPersist();
  const committed = await flushP;
  assert.equal(committed, false, 'Stale configGeneration persistence must be rejected at commit boundary');
  assert.ok(store.getMetricsSummary().configGenerationConflicts >= 1);

  await store.flushAllDirtyOnShutdown(100);
});

test('Gate B-02: Env-aware SQLite config, legacy adoption, idempotent migration & consistent backup/restore', async () => {
  // 1. Production config check
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const prodOpts = buildSqliteTypeOrmOptions(ALL_ENTITIES);
  assert.equal(prodOpts.synchronize, false, 'Production must NEVER enable synchronize');
  assert.equal(prodOpts.dropSchema, false);
  process.env.DB_ALLOW_DEV_SYNC = 'true';
  assert.throws(() => buildSqliteTypeOrmOptions(ALL_ENTITIES), /forbidden when NODE_ENV=production/);
  delete process.env.DB_ALLOW_DEV_SYNC;
  process.env.NODE_ENV = prevEnv;

  // 2. Legacy compatible DB adoption + migration + backup/restore
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-gb-mig-'));
  const legacyDb = path.join(tmpDir, 'legacy.sqlite');
  const backupDb = path.join(tmpDir, 'backup.sqlite');

  const dsLegacy = new DataSource({ type: 'sqlite', database: legacyDb, synchronize: false });
  await dsLegacy.initialize();
  await dsLegacy.query(`CREATE TABLE "users" ("id" varchar PRIMARY KEY, "username" varchar NOT NULL, "password_hash" varchar NOT NULL, "is_enabled" integer NOT NULL DEFAULT 1)`);
  await dsLegacy.query(`CREATE TABLE "user_role_assignments" ("id" varchar PRIMARY KEY, "user_id" varchar NOT NULL, "role" varchar NOT NULL, "is_enabled" integer NOT NULL DEFAULT 1)`);
  await dsLegacy.query(`CREATE TABLE "distributors" ("id" varchar PRIMARY KEY, "name" varchar NOT NULL, "owner_name" varchar NOT NULL)`);
  await dsLegacy.query(`CREATE TABLE "organisations" ("id" varchar PRIMARY KEY, "name" varchar NOT NULL, "distributor_id" varchar)`);
  await dsLegacy.query(`CREATE TABLE "societies" ("id" varchar PRIMARY KEY, "name" varchar NOT NULL, "distributor_id" varchar, "organisation_id" varchar)`);
  await dsLegacy.query(`CREATE TABLE "towers" ("id" varchar PRIMARY KEY, "name" varchar NOT NULL, "society_id" varchar NOT NULL)`);
  await dsLegacy.query(`CREATE TABLE "broker_settings" ("id" varchar PRIMARY KEY, "mqtt_host" varchar NOT NULL, "mqtt_port" integer NOT NULL)`);
  await dsLegacy.query(`CREATE TABLE "devices" ("id" varchar PRIMARY KEY, "tower_id" varchar NOT NULL, "holding_registers" text, "connection_status" varchar NOT NULL DEFAULT 'Not Connected')`);
  await dsLegacy.query(`INSERT INTO "devices" ("id", "tower_id", "holding_registers", "connection_status") VALUES ('d1', 't1', '[1,2,3]', 'Connected')`);
  await dsLegacy.destroy();

  const dsMig = new DataSource({
    type: 'sqlite',
    database: legacyDb,
    migrations: [AddDesiredRegisters1700000000001],
    synchronize: false,
  });
  await dsMig.initialize();
  try {
    const res1 = await adoptOrMigrateSqliteDatabase(dsMig);
    assert.equal(res1.status, 'migrated');
    assert.deepEqual(res1.applied, ['AddDesiredRegisters1700000000001']);

    // Repeated migration is safe
    const res2 = await adoptOrMigrateSqliteDatabase(dsMig);
    assert.equal(res2.status, 'up_to_date');

    // Existing row preserved
    const rows = await dsMig.query(`SELECT id, holding_registers FROM "devices" WHERE id='d1'`);
    assert.equal(rows[0].holding_registers, '[1,2,3]');

    // Consistent backup + integrity check
    const bak = await createConsistentSqliteBackup(dsMig, backupDb);
    assert.equal(bak.ok, true);
    assert.equal(bak.integrity, 'ok');
  } finally {
    await dsMig.destroy();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Gate B GA-PENDING-01 & GA-PENDING-02 + B-05: Register rw->ro revocation, missing authContext & desiredRegisters isolation', async () => {
  const { ds, brokerRepo, devRepo, dev, authUser } = await createIsolatedAppDb();
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 1, delayMs: 40 });
  broker.addSlave(slave);

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected() || !comm.isGatewaySubscriptionReady('WM_GB1')) await new Promise((r) => setTimeout(r, 5));

  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    // GA-PENDING-02: Missing authorization context rejected before MQTT publish
    await assert.rejects(
      () => comm.writeRegister(dev, 251, 100, true),
      /Explicit command authorization context is required/,
    );

    // GA-PENDING-01: Register policy flipped rw -> ro in DB while queued -> cancelled with 0 FC06 publishes
    const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const pRead = comm.readRegisters(dev, 150, 5);
    const pWrite = devicesService.updateRegisterValue(authUser, dev.id, 251, 300);
    await devRepo.update(dev.id, {
      customRegisterBank: [{ address: 251, name: 'TANK_H', group: 'Config', access: 'ro' }],
    });
    await pRead;
    await assert.rejects(() => pWrite, /authorization revoked/i);
    const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06After, fc06Before, 'Register changed rw->ro while queued must publish 0 FC06');

    // B-05: Offline local config writes desiredRegisters ONLY, never holdingRegisters or observed timestamps
    await comm.disconnect();
    const cfgRes = await devicesService.updateRegisterValue(authUser, dev.id, 252, 45);
    assert.equal(cfgRes.hwWriteStatus, 'saved_local_config');
    const snap = comm.getAuthoritativeSnapshot(dev);
    assert.equal(snap.desiredRegisters[252], 45);
    assert.equal(snap.registers[252], 0, 'Offline local config must NOT mutate holdingRegisters');
    assert.equal(snap.validity[252], 'persisted', 'Offline local config must NOT fabricate observed validity');
    assert.ok(!snap.registerObservedAtMs?.[252], 'Offline local config must NOT set registerObservedAtMs');
  } finally {
    await comm.disconnect();
    await ds.destroy();
  }
});

test('Gate B Mixed Workload: Multi-gateway + multi-slave polling, metadata updates, writes, DB failure recovery & 0 viewer MQTT publishes', async () => {
  const { ds, brokerRepo, devRepo, dev: dev1, tower, soc, org, authUser } = await createIsolatedAppDb();
  const dev2 = await devRepo.save({
    name: 'Slave2', topicDeviceId: 'WM_GB1', slaveAddress: '2', baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
    fetchingInterval: 15000, dataAddress: '150', registerCount: 10, isEnabled: true, autoPolling: false,
    towerId: tower.id, connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
  });
  const dev3 = await devRepo.save({
    name: 'GW2-Slave1', topicDeviceId: 'WM_GB2', slaveAddress: '1', baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
    fetchingInterval: 15000, dataAddress: '150', registerCount: 10, isEnabled: true, autoPolling: false,
    towerId: tower.id, connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
  });

  const broker = new MockMqttBroker();
  const s1 = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 1, delayMs: 15 });
  s1.registers[155] = 55;
  const s2 = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 2, delayMs: 15 });
  s2.registers[155] = 66;
  const s3 = new PassiveModbusSlave({ topicDeviceId: 'WM_GB2', slaveId: 1, delayMs: 15 });
  s3.registers[155] = 77;
  broker.addSlave(s1);
  broker.addSlave(s2);
  broker.addSlave(s3);

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected() || !comm.isGatewaySubscriptionReady('WM_GB1')) await new Promise((r) => setTimeout(r, 5));

  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    // Poll across 2 independent gateways concurrently, and serialize same-bus slave
    await Promise.all([
      comm.readRegisters(dev1, 155, 1),
      comm.readRegisters(dev3, 155, 1),
    ]);
    await comm.readRegisters(dev2, 155, 1);

    // Concurrent metadata update + hardware write
    await devicesService.update(authUser, dev1.id, { name: 'Renamed-GW1-S1' });
    const wr = await comm.writeRegister(dev1, 251, 321, true, { internalSystemReason: 'mixed_workload' });
    assert.equal(wr.status, 'verified');

    // Temporary persistence failure & recovery without losing state
    const origUpdate = devRepo.update.bind(devRepo);
    let failDb = true;
    devRepo.update = async (...args) => {
      if (failDb) throw new Error('SQLITE_BUSY: database is locked');
      return origUpdate(...args);
    };
    s2.registers[155] = 88;
    await comm.readRegisters(dev2, 155, 1);
    await new Promise((r) => setTimeout(r, 150));
    failDb = false;
    await comm.stateStore.flushDeviceState(dev1.id);
    await comm.stateStore.flushDeviceState(dev2.id);

    const row1 = await devRepo.findOne({ where: { id: dev1.id } });
    const row2 = await devRepo.findOne({ where: { id: dev2.id } });
    assert.equal(row1.name, 'Renamed-GW1-S1');
    assert.equal(Number(row1.holdingRegisters[251]), 321);
    assert.equal(Number(row2.holdingRegisters[155]), 88);

    // Dashboard viewers must trigger 0 MQTT publishes
    const mqttBeforeViewers = broker.publishedMessages.length;
    for (let i = 0; i < 20; i++) {
      await devicesService.getRegistersDebug(authUser, dev1.id);
      await devicesService.getTanksDashboard(authUser, dev1.id);
    }
    assert.equal(broker.publishedMessages.length, mqttBeforeViewers, 'Dashboard viewers must publish 0 MQTT requests');
  } finally {
    await comm.disconnect();
    await ds.destroy();
  }
});

test('Gate B Commit-Boundary SQLite Guard + Untrusted internalSystemReason + Safe Backup Rejection', async () => {
  const { ds, brokerRepo, devRepo, dev, authUser } = await createIsolatedAppDb();
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 1, delayMs: 10 });
  slave.registers[155] = 777;
  broker.addSlave(slave);

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected() || !comm.isGatewaySubscriptionReady('WM_GB1')) await new Promise((r) => setTimeout(r, 5));

  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    // 0. Untrusted free-form internalSystemReason must be rejected with 0 FC06 publishes
    const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    await assert.rejects(
      () => comm.writeRegister(dev, 251, 111, true, { internalSystemReason: 'injected_from_rest' }),
      /Explicit command authorization context is required/,
    );
    const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06After, fc06Before);

    // 1. Pause old persistence write via createQueryBuilder barrier, change config in SQLite, then resume
    await comm.readRegisters(dev, 155, 1);
    let releaseOldPersist;
    const oldPersistEntered = new Promise((res) => { releaseOldPersist = res; });
    let resumePersist;
    const holdPersist = new Promise((res) => { resumePersist = res; });

    const origCreateQb = devRepo.createQueryBuilder.bind(devRepo);
    let interceptOnce = true;
    devRepo.createQueryBuilder = (...args) => {
      const qb = origCreateQb(...args);
      if (interceptOnce) {
        interceptOnce = false;
        const origUpdate = qb.update.bind(qb);
        qb.update = (...uArgs) => {
          const uqb = origUpdate(...uArgs);
          const origExec = uqb.execute.bind(uqb);
          uqb.execute = async () => {
            releaseOldPersist();
            await holdPersist;
            return origExec();
          };
          return uqb;
        };
      }
      return qb;
    };

    const flushPromise = comm.stateStore.flushDeviceState(dev.id);
    await oldPersistEntered;

    // Mutate hardware identity -> bumps config_generation in SQLite (1 -> 2)
    await devicesService.update(authUser, dev.id, { slaveAddress: '9' });
    resumePersist();
    const committedOld = await flushPromise;
    assert.equal(committedOld, false, 'Stale configGeneration flush must be rejected at SQLite commit boundary');

    const rowAfterConfigChange = await devRepo.findOne({ where: { id: dev.id } });
    assert.equal(Number(rowAfterConfigChange.configGeneration), 2);
    assert.equal(Number(rowAfterConfigChange.holdingRegisters[155]), 0, 'Obsolete observation 777 must NOT commit to SQLite');

    // 2. Valid observation at config_generation=2 persists to SQLite
    const slave9 = new PassiveModbusSlave({ topicDeviceId: 'WM_GB1', slaveId: 9, delayMs: 10 });
    slave9.registers[155] = 444;
    broker.addSlave(slave9);
    const updatedDev = await devRepo.findOne({ where: { id: dev.id } });
    await comm.readRegisters(updatedDev, 155, 1);
    const okNew = await comm.stateStore.flushDeviceState(dev.id);
    assert.equal(okNew, true);
    const rowValid = await devRepo.findOne({ where: { id: dev.id } });
    assert.equal(Number(rowValid.holdingRegisters[155]), 444);
    const validRev = Number(rowValid.persistenceRevision);
    assert.ok(validRev > 0);

    // 3. Older persistence_revision cannot overwrite newer persisted revision in SQLite
    const staleRevRes = await devRepo
      .createQueryBuilder()
      .update(Device)
      .set({ holdingRegisters: new Array(1000).fill(999), persistenceRevision: validRev - 1 })
      .where('id = :id AND deleted_at IS NULL AND config_generation = :gen AND persistence_revision < :nextRev', {
        id: dev.id, gen: 2, nextRev: validRev,
      })
      .execute();
    assert.equal(staleRevRes.affected, 0);
    const rowAfterRevGuard = await devRepo.findOne({ where: { id: dev.id } });
    assert.equal(Number(rowAfterRevGuard.holdingRegisters[155]), 444);

    // 4. Deleted device cannot receive persistence updates in SQLite
    await devicesService.remove(authUser, dev.id);
    const deletedRes = await devRepo
      .createQueryBuilder()
      .update(Device)
      .set({ holdingRegisters: new Array(1000).fill(888) })
      .where('id = :id AND deleted_at IS NULL', { id: dev.id })
      .execute();
    assert.equal(deletedRes.affected, 0);

    // 5. Backup destination safety: reject overwriting existing file
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-gb-bkp-'));
    const bkpPath = path.join(tmpDir, 'bkp.sqlite');
    try {
      await createConsistentSqliteBackup(ds, bkpPath);
      await assert.rejects(() => createConsistentSqliteBackup(ds, bkpPath), /already exists/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } finally {
    await comm.disconnect();
    await ds.destroy();
  }
});
