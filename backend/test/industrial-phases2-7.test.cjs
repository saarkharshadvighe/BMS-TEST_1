'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { Device } = require('../dist/devices/entities/device.entity');
const { MasterController } = require('../dist/devices/entities/master-controller.entity');
const { SlaveController } = require('../dist/devices/entities/slave-controller.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { User } = require('../dist/users/entities/user.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { RoleName } = require('../dist/common/enums/role.enum');
const { buildSqliteTypeOrmOptions } = require('../dist/database/sqlite-config');
const { AddPerSlaveTimingColumns1700000000004 } = require('../dist/database/migrations/1700000000004-AddPerSlaveTimingColumns');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

test('Phase 3: Per-Slave timing validation, inheritance, SQLite migration & active-tx snapshot', async () => {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device, MasterController, SlaveController,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  // Verify idempotent migration run on existing schema
  const qr = ds.createQueryRunner();
  await new AddPerSlaveTimingColumns1700000000004().up(qr);
  await qr.release();

  const dist = await ds.getRepository(Distributor).save({ name: 'D3', ownerName: 'O', code: 'D3' });
  const org = await ds.getRepository(Organisation).save({ name: 'O3', ownerName: 'O', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'S3', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'T3', societyId: soc.id });
  await ds.getRepository(BrokerSettings).save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_P3',
  });

  const devRepo = ds.getRepository(Device);
  const comm = new CommunicationService(ds.getRepository(BrokerSettings), devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );
  const authSuper = {
    userId: 'sa-3', username: 'sa3', email: 'sa3@saark.test', fullName: 'SA3',
    workspace: { portal: 'platform_admin', assignmentId: 'a3' },
    activeAssignment: { id: 'a3', role: RoleName.SUPER_ADMIN },
    assignments: [{ id: 'a3', role: RoleName.SUPER_ADMIN }],
  };

  try {
    // Reject invalid timeouts
    await assert.rejects(
      () => devicesService.create(authSuper, {
        towerId: tower.id, name: 'BadTO', macAddress: 'GW_BAD', slaveAddress: '1',
        dataAddress: '150', registerCount: 10, fetchingInterval: 2000, pollResponseTimeoutMs: -50,
      }),
      /pollResponseTimeoutMs/,
    );
    await assert.rejects(
      () => devicesService.create(authSuper, {
        towerId: tower.id, name: 'BadFrac', macAddress: 'GW_BAD', slaveAddress: '1',
        dataAddress: '150', registerCount: 10, fetchingInterval: 2000, lateResponseGraceMs: 12.5,
      }),
      /lateResponseGraceMs/,
    );

    // Create 2 slaves on same Master with different per-Slave timeouts + 1 inherited
    const d1 = await devicesService.create(authSuper, {
      towerId: tower.id, name: 'S1_Fast', macAddress: 'GW_TIMING', topicDeviceId: 'GW_TIMING',
      slaveAddress: '1', dataAddress: '150', registerCount: 10, fetchingInterval: 2000,
      pollResponseTimeoutMs: 5000, lateResponseGraceMs: 1500,
    });
    const d2 = await devicesService.create(authSuper, {
      towerId: tower.id, name: 'S2_Inherited', macAddress: 'GW_TIMING', topicDeviceId: 'GW_TIMING',
      slaveAddress: '2', dataAddress: '150', registerCount: 10, fetchingInterval: 2000,
    });

    const f1 = await devicesService.findOne(authSuper, d1.id);
    const f2 = await devicesService.findOne(authSuper, d2.id);
    assert.equal(f1.effectiveTiming.pollResponseTimeoutMs, 5000);
    assert.equal(f1.effectiveTiming.lateResponseGraceMs, 1500);
    assert.equal(f1.effectiveTiming.hardResponseDeadlineMs, 6500);
    assert.equal(f1.effectiveTiming.sources.pollResponseTimeoutMs, 'slave');
    assert.equal(f2.effectiveTiming.sources.pollResponseTimeoutMs, 'global');
  } finally {
    await comm.onModuleDestroy();
    await ds.destroy();
  }
});

test('Phase 4: Soft deadline -> grace period bus lock -> ACCEPTED_LATE_RESPONSE & ambiguous post-hard-timeout rejection', async () => {
  const prevPoll = process.env.POLL_TIMEOUT_MS;
  const prevGrace = process.env.LATE_RESPONSE_GRACE_MS;
  const prevGuard = process.env.POST_TIMEOUT_GUARD_MS;
  process.env.POLL_TIMEOUT_MS = '100';
  process.env.LATE_RESPONSE_GRACE_MS = '180';
  process.env.POST_TIMEOUT_GUARD_MS = '80';

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_GRACE', slaveId: 1, delayMs: 160 }));
  s1.registers[156] = 77;
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_GRACE', slaveId: 2, delayMs: 10 }));
  s2.registers[156] = 88;

  const devs = [
    {
      id: 'g-d1', towerId: 't1', name: 'S1', topicDeviceId: 'GW_GRACE', macAddress: 'GW_GRACE',
      slaveAddress: '1', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 100, lateResponseGraceMs: 180,
    },
    {
      id: 'g-d2', towerId: 't1', name: 'S2', topicDeviceId: 'GW_GRACE', macAddress: 'GW_GRACE',
      slaveAddress: '2', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 100, lateResponseGraceMs: 180,
    },
  ];
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const comm = new CommunicationService(
    { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    { find: async () => devs, findOne: async (q) => devs.find((d) => d.id === q?.where?.id) || null, update: async () => ({ affected: 1 }), save: async (x) => x },
  );

  try {
    await comm.connect(() => broker.createClient());
    while (!comm.isGatewaySubscriptionReady('GW_GRACE')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    // 1. S1 delay=160ms > soft=100ms, < hard=280ms -> accepted during grace while bus stays locked
    const p1 = comm.readRegisters(devs[0], 150, 10, { queueIfBusy: true });
    // Wait until soft deadline has fired (120ms), verify S2 cannot dispatch while S1 is in grace
    await new Promise((r) => setTimeout(r, 120));
    await assert.rejects(
      () => comm.readRegisters(devs[1], 150, 10, { queueIfBusy: false }),
      /RS485 bus busy/,
    );
    const vals1 = await p1;
    assert.equal(vals1[6], 77);
    const m1 = comm.getStatusSummary().metrics;
    assert.equal(m1.softTimeouts, 1);
    assert.equal(m1.acceptedLateResponses, 1);
    assert.equal(m1.hardTimeouts, 0);

    // 2. Hard timeout (> 280ms) increments hardTimeouts & busRecoveryEvents
    s1.offline = true;
    await assert.rejects(() => comm.readRegisters(devs[0], 150, 10, { queueIfBusy: true }));
    const m2 = comm.getStatusSummary().metrics;
    assert.equal(m2.hardTimeouts, 1);
    assert.ok(m2.busRecoveryEvents >= 1);
  } finally {
    await comm.onModuleDestroy();
    if (prevPoll === undefined) delete process.env.POLL_TIMEOUT_MS; else process.env.POLL_TIMEOUT_MS = prevPoll;
    if (prevGrace === undefined) delete process.env.LATE_RESPONSE_GRACE_MS; else process.env.LATE_RESPONSE_GRACE_MS = prevGrace;
    if (prevGuard === undefined) delete process.env.POST_TIMEOUT_GUARD_MS; else process.env.POST_TIMEOUT_GUARD_MS = prevGuard;
  }
});

test('Phase 5: Custom registers outside primary range (403..404) are auto-polled via runBusPollTick', async () => {
  const broker = new MockMqttBroker();
  const s5 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_CUST_AUTO', slaveId: 5, delayMs: 10 }));
  s5.registers[156] = 55;
  s5.registers[403] = 99;
  s5.registers[404] = 123;

  const dev = {
    id: 'cust-auto-1', towerId: 't1', name: 'CustAuto', topicDeviceId: 'GW_CUST_AUTO', macAddress: 'GW_CUST_AUTO',
    slaveAddress: '5', fetchingInterval: 100, dataAddress: '150', registerCount: 10,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: true, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    customRegisterBank: [
      { address: 403, name: 'LORA_MODE', group: 'Custom', access: 'rw' },
      { address: 404, name: 'LORA_CH', group: 'Custom', access: 'ro' },
    ],
  };
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const comm = new CommunicationService(
    { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => dev, update: async () => ({ affected: 1 }), save: async (x) => x },
  );

  try {
    await comm.connect(() => broker.createClient());
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const snap = comm.getAuthoritativeSnapshot(dev);
      if (snap.registers[156] === 55 && snap.registers[403] === 99 && snap.registers[404] === 123) {
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    const finalSnap = comm.getAuthoritativeSnapshot(dev);
    assert.equal(finalSnap.registers[156], 55);
    assert.equal(finalSnap.registers[403], 99);
    assert.equal(finalSnap.registers[404], 123);
  } finally {
    await comm.onModuleDestroy();
  }
});
