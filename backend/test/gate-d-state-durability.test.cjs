'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '120';
process.env.WRITE_TIMEOUT_MS = '120';
process.env.POST_TIMEOUT_GUARD_MS = '80';

const { DataSource } = require('typeorm');
const { CommunicationService } = require('../dist/communication/communication.service');
const { WriteCommandService } = require('../dist/communication/write-command.service');
const { WriteCommand } = require('../dist/communication/entities/write-command.entity');
const { DevicesService } = require('../dist/devices/devices.service');
const { Device } = require('../dist/devices/entities/device.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { RoleName } = require('../dist/common/enums/role.enum');
const { decodeModbusRtuRequest } = require('../dist/communication/modbus-raw');
const { AddDesiredRegisters1700000000001 } = require('../dist/database/migrations/1700000000001-AddDesiredRegisters');
const { AddCommitBoundaryColumns1700000000002 } = require('../dist/database/migrations/1700000000002-AddCommitBoundaryColumns');
const { AddWriteCommandsTable1700000000003 } = require('../dist/database/migrations/1700000000003-AddWriteCommandsTable');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeDev(id, topicDeviceId, slaveAddress, opts = {}) {
  return {
    id,
    towerId: opts.towerId || 't1',
    name: opts.name || id,
    topicDeviceId,
    macAddress: opts.macAddress || topicDeviceId,
    slaveAddress: String(slaveAddress),
    fetchingInterval: opts.fetchingInterval ?? 200,
    dataAddress: opts.dataAddress || '150',
    registerCount: opts.registerCount ?? 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: opts.autoPolling ?? false,
    isEnabled: opts.isEnabled ?? true,
    connectionStatus: 'Not Connected',
    holdingRegisters: opts.holdingRegisters ?? [],
    sensorSlots: opts.sensorSlots || [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: 10000 },
    ],
    customRegisterBank: opts.customRegisterBank || null,
    configGeneration: opts.configGeneration ?? 1,
    persistenceRevision: opts.persistenceRevision ?? 0,
    deletedAt: null,
  };
}

function makeRepos(initialDevs) {
  const devices = new Map(initialDevs.map((d) => [d.id, d]));
  const settings = {
    id: 's1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    pollingIntervalSeconds: 2,
    autoReconnect: false,
  };
  const brokerRepo = {
    find: async () => [settings],
    findOne: async () => settings,
    create: (x) => x,
    save: async (x) => Object.assign(settings, x),
  };
  const deviceRepo = {
    find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
    findOne: async (q) => {
      const id = q?.where?.id;
      const d = id ? devices.get(id) : Array.from(devices.values())[0];
      return d && !d.deletedAt ? d : null;
    },
    update: async (id, patch) => {
      const cur = devices.get(id);
      if (cur) Object.assign(cur, patch);
      return { affected: cur ? 1 : 0 };
    },
    save: async (d) => {
      devices.set(d.id, d);
      return d;
    },
  };
  return { devices, settings, brokerRepo, deviceRepo };
}

function makeSuperUser() {
  return {
    userId: 'sa-1',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
  };
}

test('D-PRE-03, D-PRE-04, D-PRE-05: Cross-Master quarantine isolation, runtime broker sim block & FC16 rejection', async () => {
  // D-PRE-05: Unsupported FC16 rejected
  const fc16Frame = Buffer.from([1, 16, 0, 251, 0, 2, 4, 0, 100, 0, 50, 0, 0]);
  assert.equal(decodeModbusRtuRequest(fc16Frame).valid, false);

  const broker = new MockMqttBroker();
  const m1s9 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M1', slaveId: 9, offline: true }));
  const m2s9 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M2', slaveId: 9, delayMs: 5 }));
  m2s9.registers[251] = 333;

  const d1 = makeDev('m1-s9', 'M1', 9);
  const d2 = makeDev('m2-s9', 'M2', 9);
  const { brokerRepo, deviceRepo } = makeRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  await assert.rejects(() => comm.sendModbusQuickCommand({ deviceId: d2.id, fc: 16, address: 251, qtyOrValue: 2 }), /Only FC03.*FC06/i);

  // D-PRE-04: Runtime broker alias / host check blocks simulation
  const origEnv = process.env.NODE_ENV;
  const origIso = process.env.MQTT_TEST_ISOLATED;
  process.env.NODE_ENV = 'development';
  process.env.MQTT_TEST_ISOLATED = 'false';
  assert.equal(comm.isSimulationBlocked(), true);
  process.env.NODE_ENV = origEnv;
  process.env.MQTT_TEST_ISOLATED = origIso;

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('M2')) await new Promise((r) => setTimeout(r, 5));

  try {
    // D-PRE-03 + D12: M1 Slave 9 timeout does NOT quarantine M2 Slave 9
    await assert.rejects(() => comm.readRegisters(d1, 150, 10, { purpose: 'manual_read', queueIfBusy: false }));
    const m2Regs = await comm.readRegisters(d2, 251, 10, { purpose: 'manual_read', queueIfBusy: false });
    assert.equal(m2Regs[0], 333);
    assert.equal(comm.stateStore.getDeviceSnapshot('m2-s9').registers[251], 333);
    assert.equal(comm.stateStore.getDeviceSnapshot('m1-s9')?.validity?.[251] ?? 'unknown', 'unknown');
  } finally {
    await comm.disconnect();
  }
});

test('D01-D08, D16-D19, D46-D48: Register validity range isolation, invalid raw pct not clamped, derived validity & motorStatus', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_D1', slaveId: 1, delayMs: 5 }));
  s1.registers[156] = 150; // Invalid raw > 100% (Tank 1 WATER_LEVEL_PCT = 151+5 = 156)
  s1.registers[153] = 45;
  s1.registers[152] = 1;

  const d1 = makeDev('d1', 'GW_D1', 1);
  const { brokerRepo, deviceRepo } = makeRepos([d1]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const devSvc = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 't1', societyId: 's1', name: 'T1' }) },
    { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1', name: 'S1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    null,
    { log: async () => {} },
    comm,
  );
  const user = makeSuperUser();

  // D01 + D04 + D05 + D06 + D48: Newly registered device has UNKNOWN state
  const dash0 = await devSvc.getTanksDashboard(user, d1.id);
  assert.equal(dash0.tanks[0].levelPercent, null);
  assert.equal(dash0.tanks[0].currentLiters, null);
  assert.equal(dash0.tanks[0].relayOn, null);
  assert.equal(dash0.tanks[0].faultState, 'UNKNOWN');
  assert.equal(dash0.tanks[0].dataQuality, 'UNKNOWN');

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_D1')) await new Promise((r) => setTimeout(r, 5));

  try {
    // D07 + D19: Reading 150..159 marks ONLY 150..159 observed; 251..327 remain unknown
    await comm.readRegisters(d1, 150, 10, { purpose: 'manual_read', queueIfBusy: true });
    const snap = comm.stateStore.getDeviceSnapshot(d1.id);
    assert.equal(snap.validity[156], 'observed');
    assert.equal(snap.validity[251], 'unknown');
    assert.equal(snap.registerObservedAtMs[251], 0);

    // D47 + D48: Invalid raw 150% is NOT clamped to 100%; dataQuality=INVALID, currentLiters=null, motorStatus=UNKNOWN
    const dashBad = await devSvc.getTanksDashboard(user, d1.id);
    assert.equal(dashBad.tanks[0].rawLevelPercent, 150);
    assert.equal(dashBad.tanks[0].levelPercent, null);
    assert.equal(dashBad.tanks[0].currentLiters, null);
    assert.equal(dashBad.tanks[0].dataQuality, 'INVALID');
    assert.equal(dashBad.tanks[0].motorStatus, 'UNKNOWN');

    // D-PRE-02: Latency summary check after verified write
    const wr = await comm.writeRegister(d1, 253, 88, true, { authorizeBeforeDispatch: async () => true });
    assert.equal(wr.verified, true);
    const lat = comm.getWriteCommandLatencySummary();
    console.log('[D-PRE-02 Write Latency]', JSON.stringify(lat));
    assert.ok(lat.totalCompletion.count >= 1);
    assert.ok(lat.writeAck.count >= 1);
    assert.ok(lat.verification.count >= 1);
  } finally {
    await comm.disconnect();
  }
});

test('D30-D34: Real child-process stop & restart against file-backed SQLite preserves command history, no-replay & idempotency', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-gate-d-'));
  const dbFile = path.join(tmpDir, 'gate-d-restart.sqlite');
  const script1 = path.join(tmpDir, 'phase1.cjs');
  const script2 = path.join(tmpDir, 'phase2.cjs');

  const commonHeader = `
    process.env.NODE_ENV = 'test';
    process.env.MQTT_TEST_ISOLATED = 'true';
    process.env.SQLITE_DB_PATH = ${JSON.stringify(dbFile)};
    require('reflect-metadata');
    const { DataSource } = require('typeorm');
    const { APP_ENTITIES } = require(${JSON.stringify(path.resolve(__dirname, '../dist/database/data-source.js'))});
    const { WriteCommand } = require(${JSON.stringify(path.resolve(__dirname, '../dist/communication/entities/write-command.entity.js'))});
    const { WriteCommandService } = require(${JSON.stringify(path.resolve(__dirname, '../dist/communication/write-command.service.js'))});
    const { AddDesiredRegisters1700000000001 } = require(${JSON.stringify(path.resolve(__dirname, '../dist/database/migrations/1700000000001-AddDesiredRegisters.js'))});
    const { AddCommitBoundaryColumns1700000000002 } = require(${JSON.stringify(path.resolve(__dirname, '../dist/database/migrations/1700000000002-AddCommitBoundaryColumns.js'))});
    const { AddWriteCommandsTable1700000000003 } = require(${JSON.stringify(path.resolve(__dirname, '../dist/database/migrations/1700000000003-AddWriteCommandsTable.js'))});
  `;

  fs.writeFileSync(
    script1,
    `${commonHeader}
    (async () => {
      const ds = new DataSource({
        type: 'sqlite',
        database: ${JSON.stringify(dbFile)},
        entities: APP_ENTITIES,
        synchronize: true,
        migrations: [AddDesiredRegisters1700000000001, AddCommitBoundaryColumns1700000000002, AddWriteCommandsTable1700000000003],
        migrationsRun: false,
      });
      await ds.initialize();
      const wcs = new WriteCommandService(ds.getRepository(WriteCommand));
      const c1 = wcs.createCommand({
        userId: 'u1', username: 'op1', deviceId: 'dev-r1', gatewayId: 'GW_R', busId: 'GW_R',
        slaveId: 1, registerAddress: 253, requestedValue: 80, idempotencyKey: 'restart-idem-1',
      }).record;
      wcs.transition(c1.commandId, 'VALIDATED');
      wcs.transition(c1.commandId, 'VERIFIED_SUCCESS', 'ok', { actualObservedValue: 80, stateRevision: 5 });

      const c2 = wcs.createCommand({
        userId: 'u1', username: 'op1', deviceId: 'dev-r1', gatewayId: 'GW_R', busId: 'GW_R',
        slaveId: 1, registerAddress: 251, requestedValue: 320,
      }).record;
      wcs.transition(c2.commandId, 'WAITING_FOR_ACK', 'sent before crash');
      await wcs.flushPersistence();
      console.log(JSON.stringify({ c1Id: c1.commandId, c2Id: c2.commandId }));
      await ds.destroy();
    })();
    `,
  );

  fs.writeFileSync(
    script2,
    `${commonHeader}
    (async () => {
      const ds = new DataSource({
        type: 'sqlite',
        database: ${JSON.stringify(dbFile)},
        entities: APP_ENTITIES,
        synchronize: false,
        migrations: [AddDesiredRegisters1700000000001, AddCommitBoundaryColumns1700000000002, AddWriteCommandsTable1700000000003],
        migrationsRun: true,
      });
      await ds.initialize();
      const wcs = new WriteCommandService(ds.getRepository(WriteCommand));
      const res = await wcs.hydrateFromDatabase();
      const list = wcs.getDeviceCommands('dev-r1', 10);
      const dup = wcs.createCommand({
        userId: 'u1', deviceId: 'dev-r1', gatewayId: 'GW_R', busId: 'GW_R',
        slaveId: 1, registerAddress: 253, requestedValue: 80, idempotencyKey: 'restart-idem-1',
      });
      console.log(JSON.stringify({ res, states: list.map((x) => ({ id: x.commandId, state: x.state, uncertain: x.stateUncertainty })), deduplicated: dup.deduplicated, dupId: dup.record.commandId }));
      await ds.destroy();
    })();
    `,
  );

  try {
    const childEnv = { ...process.env, NODE_PATH: path.resolve(__dirname, '../node_modules') };
    const out1 = JSON.parse(execFileSync(process.execPath, [script1], { encoding: 'utf8', env: childEnv }).trim().split('\n').pop());
    const out2 = JSON.parse(execFileSync(process.execPath, [script2], { encoding: 'utf8', env: childEnv }).trim().split('\n').pop());

    assert.equal(out2.res.restored, 2);
    assert.equal(out2.res.interrupted, 1);
    const c1After = out2.states.find((x) => x.id === out1.c1Id);
    const c2After = out2.states.find((x) => x.id === out1.c2Id);
    assert.equal(c1After.state, 'VERIFIED_SUCCESS');
    assert.equal(c2After.state, 'COMMUNICATION_LOST');
    assert.equal(c2After.uncertain, true);
    assert.equal(out2.deduplicated, true);
    assert.equal(out2.dupId, out1.c1Id);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
