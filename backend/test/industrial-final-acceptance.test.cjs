'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_JITTER_MAX_MS = '0';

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
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

test('Phase 8.2: Mandatory 4-Slave mixed timeouts (2.2s/7.0s/offline/1.8s) + independent Master B + recovery', async () => {
  const prevGuard = process.env.POST_TIMEOUT_GUARD_MS;
  process.env.POST_TIMEOUT_GUARD_MS = '100';

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_MA', slaveId: 1, delayMs: 2200 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_MA', slaveId: 2, delayMs: 7000 }));
  const s3 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_MA', slaveId: 3, offline: true }));
  const s4 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_MA', slaveId: 4, delayMs: 1800 }));
  const sb = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_MB', slaveId: 1, delayMs: 50 }));

  s1.registers[156] = 21;
  s2.registers[156] = 42;
  s3.registers[156] = 63;
  s4.registers[156] = 84;
  sb.registers[156] = 95;

  const devs = [
    {
      id: 'ma-s1', towerId: 't1', name: 'MA-S1', topicDeviceId: 'GW_MA', macAddress: 'GW_MA',
      slaveAddress: '1', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 4000, lateResponseGraceMs: 2000,
    },
    {
      id: 'ma-s2', towerId: 't1', name: 'MA-S2', topicDeviceId: 'GW_MA', macAddress: 'GW_MA',
      slaveAddress: '2', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 6000, lateResponseGraceMs: 2000,
    },
    {
      id: 'ma-s3', towerId: 't1', name: 'MA-S3', topicDeviceId: 'GW_MA', macAddress: 'GW_MA',
      slaveAddress: '3', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 8000, lateResponseGraceMs: 3000,
      offlineFailureThreshold: 1, offlineRecoveryIntervalMs: 1000,
    },
    {
      id: 'ma-s4', towerId: 't1', name: 'MA-S4', topicDeviceId: 'GW_MA', macAddress: 'GW_MA',
      slaveAddress: '4', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 5000, lateResponseGraceMs: 2000,
    },
    {
      id: 'mb-s1', towerId: 't1', name: 'MB-S1', topicDeviceId: 'GW_MB', macAddress: 'GW_MB',
      slaveAddress: '1', fetchingInterval: 60000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      pollResponseTimeoutMs: 2000, lateResponseGraceMs: 500,
    },
  ];
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const comm = new CommunicationService(
    { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    { find: async () => devs, findOne: async (q) => devs.find((d) => d.id === q?.where?.id) || null, update: async () => ({ affected: 1 }), save: async (x) => x },
  );

  try {
    await comm.connect(() => broker.createClient());
    while (!comm.isGatewaySubscriptionReady('GW_MA') || !comm.isGatewaySubscriptionReady('GW_MB')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    // Run Master B repeatedly in parallel while Master A runs S1 (2.2s), S2 (7.0s late), S3 (11s timeout), S4 (1.8s)
    let mbSuccess = 0;
    let mbStop = false;
    const mbLoop = (async () => {
      while (!mbStop) {
        await comm.readRegisters(devs[4], 150, 10, { queueIfBusy: true });
        mbSuccess += 1;
        await new Promise((r) => setTimeout(r, 80));
      }
    })();

    // S1 (2200ms < 4000ms) -> early online
    const r1 = await comm.readRegisters(devs[0], 150, 10, { queueIfBusy: true });
    assert.equal(r1[6], 21);

    // S2 (7000ms > 6000ms soft, < 8000ms hard) -> accepted late
    const r2 = await comm.readRegisters(devs[1], 150, 10, { queueIfBusy: true });
    assert.equal(r2[6], 42);

    // S3 (offline -> 11000ms hard timeout -> offlineFailureThreshold=1 -> OFFLINE)
    await assert.rejects(() => comm.readRegisters(devs[2], 150, 10, { queueIfBusy: true }));
    await new Promise((r) => setTimeout(r, 150)); // pass postTimeoutGuardMs=100

    // S4 (1800ms < 5000ms) -> online after S3 recovery guard
    const r4 = await comm.readRegisters(devs[3], 150, 10, { queueIfBusy: true });
    assert.equal(r4[6], 84);

    // S3 recovers when brought back online
    s3.offline = false;
    const r3Rec = await comm.readRegisters(devs[2], 150, 10, { queueIfBusy: true });
    assert.equal(r3Rec[6], 63);

    mbStop = true;
    await mbLoop;

    assert.ok(mbSuccess >= 20, `Master B was blocked by Master A: mbSuccess=${mbSuccess}`);
    const status = comm.getStatusSummary();
    assert.ok(status.metrics.acceptedLateResponses >= 1);
    assert.ok(status.metrics.hardTimeouts >= 1);
    assert.equal(status.deviceOverview.onlineDevices >= 4, true);
  } finally {
    await comm.onModuleDestroy();
    if (prevGuard === undefined) delete process.env.POST_TIMEOUT_GUARD_MS; else process.env.POST_TIMEOUT_GUARD_MS = prevGuard;
  }
});

test('Phase 2 & 5: Autonomous 24x7 background polling with 0 WS viewers, dynamic add/edit/remove & MQTT disconnect safety', async () => {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device, MasterController, SlaveController,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'D247', ownerName: 'O', code: 'D247' });
  const org = await ds.getRepository(Organisation).save({ name: 'O247', ownerName: 'O', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'S247', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'T247', societyId: soc.id });
  await ds.getRepository(BrokerSettings).save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_247',
  });

  const devRepo = ds.getRepository(Device);
  const comm = new CommunicationService(ds.getRepository(BrokerSettings), devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );
  const authSuper = {
    userId: 'sa-247', username: 'sa247', email: 'sa247@saark.test', fullName: 'SA247',
    workspace: { portal: 'platform_admin', assignmentId: 'a247' },
    activeAssignment: { id: 'a247', role: RoleName.SUPER_ADMIN },
    assignments: [{ id: 'a247', role: RoleName.SUPER_ADMIN }],
  };

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_247', slaveId: 1, delayMs: 10 }));
  s1.registers[156] = 72;

  try {
    await comm.connect(() => broker.createClient());

    // Add device dynamically (0 WS viewers) -> background polling starts automatically
    const created = await devicesService.create(authSuper, {
      towerId: tower.id, name: 'Auto247', macAddress: 'GW_247', topicDeviceId: 'GW_247',
      slaveAddress: '1', dataAddress: '150', registerCount: 10, fetchingInterval: 100,
      autoPolling: true, offlineFailureThreshold: 3,
    });

    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const snap = comm.getAuthoritativeSnapshot(created);
      if (snap.registers[156] === 72) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(comm.getAuthoritativeSnapshot(created).registers[156], 72);
    assert.equal(comm.getStatusSummary().deviceOverview.onlineDevices, 1);

    // Edit timing dynamically without backend restart
    await devicesService.update(authSuper, created.id, {
      pollResponseTimeoutMs: 4500,
      lateResponseGraceMs: 1500,
      offlineFailureThreshold: 4,
    });
    const reloaded = await devicesService.findOne(authSuper, created.id);
    assert.equal(reloaded.effectiveTiming.pollResponseTimeoutMs, 4500);
    assert.equal(reloaded.effectiveTiming.offlineFailureThreshold, 4);

    // MQTT disconnect preserves last confirmed telemetry (does not fabricate 0 or offline failure)
    comm.disconnect();
    assert.equal(comm.getAuthoritativeSnapshot(created).registers[156], 72);

    // Remove device cleans up scheduler state
    await devicesService.remove(authSuper, created.id);
    assert.equal(comm.getStatusSummary().metrics.trackedDevices, 0);
  } finally {
    await comm.onModuleDestroy();
    await ds.destroy();
  }
});
