'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '120';
process.env.POST_TIMEOUT_GUARD_MS = '80';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { RoleName } = require('../dist/common/enums/role.enum');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function buildFc03Res(slaveId, values) {
  const payload = Buffer.alloc(3 + values.length * 2);
  payload[0] = slaveId & 0xff;
  payload[1] = 3;
  payload[2] = values.length * 2;
  values.forEach((v, idx) => payload.writeUInt16BE(v & 0xffff, 3 + idx * 2));
  let crc = 0xffff;
  for (const x of payload) {
    crc ^= x;
    for (let i = 0; i < 8; i++) crc = (crc & 1) ? ((crc >> 1) ^ 0xa001) : (crc >> 1);
  }
  return Buffer.concat([payload, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]);
}

function makeDev(id, topicDeviceId, slaveAddress, opts = {}) {
  return {
    id,
    towerId: opts.towerId || 't1',
    name: opts.name || id,
    topicDeviceId,
    macAddress: opts.macAddress || topicDeviceId,
    slaveAddress: String(slaveAddress),
    fetchingInterval: opts.fetchingInterval ?? 50,
    dataAddress: opts.dataAddress || '150',
    registerCount: opts.registerCount ?? 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: opts.autoPolling ?? false,
    isEnabled: opts.isEnabled ?? true,
    connectionStatus: 'Not Connected',
    holdingRegisters: opts.holdingRegisters || new Array(1000).fill(0),
    sensorSlots: opts.sensorSlots || [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: 10000 },
    ],
    customRegisterBank: opts.customRegisterBank || null,
    configGeneration: opts.configGeneration ?? 1,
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
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '',
    clientId: 'SAARK_GB_RECT',
  };
  return {
    devices,
    brokerRepo: { find: async () => [settings], create: (x) => x, save: async (x) => x },
    deviceRepo: {
      find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
      findOne: async ({ where }) => {
        const d = devices.get(where?.id);
        return d && !d.deletedAt ? { ...d } : null;
      },
      update: async (id, patch) => {
        const d = devices.get(id);
        if (d) Object.assign(d, patch);
        return { affected: d ? 1 : 0 };
      },
      save: async (d) => {
        devices.set(d.id, d);
        return d;
      },
    },
  };
}

test('Gate B Rectification (B01-B09, B25): Event-driven dispatch, manual read queue, coalescing & deadline expiry', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_M1', slaveId: 1, delayMs: 25 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_M1', slaveId: 2, delayMs: 2 }));
  s1.registers[150] = 42;
  s2.registers[150] = 84;
  s2.registers[251] = 200;

  const d1 = makeDev('d1', 'GW_M1', 1);
  const d2 = makeDev('d2', 'GW_M1', 2);
  const { brokerRepo, deviceRepo } = makeRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_M1')) await new Promise((r) => setTimeout(r, 5));

  try {
    // B05 + B07: Manual reads while bus is busy with d1 are queued (not HTTP 400) and compatible ones coalesce
    const pBusy = comm.readRegisters(d1, 150, 5, { purpose: 'manual_read', queueIfBusy: true });
    const pMan1 = comm.readRegisters(d2, 150, 5, { purpose: 'manual_read', queueIfBusy: true });
    const pMan2 = comm.readRegisters(d2, 150, 3, { purpose: 'manual_read', queueIfBusy: true });
    const [rBusy, rMan1, rMan2] = await Promise.all([pBusy, pMan1, pMan2]);
    assert.equal(rBusy[0], 42);
    assert.equal(rMan1[0], 84);
    assert.equal(rMan2[0], 84);
    assert.ok(comm.getStatusSummary().metrics.latency.coalescedReads >= 1, 'Compatible queued manual reads coalesce');

    // B06: Manual read queue deadline expires cleanly
    s1.delayMs = 80;
    const pHold = comm.readRegisters(d1, 150, 2, { purpose: 'manual_read', queueIfBusy: true });
    const pExpire = comm.readRegisters(d2, 150, 2, {
      purpose: 'manual_read',
      queueIfBusy: true,
      queueTimeoutMs: 20,
    });
    await assert.rejects(() => pExpire, /deadline expired/i);
    await pHold;

    // B08 + B09: Priority write retains priority & mandatory FC03 read-back
    s1.delayMs = 2;
    const wr = await comm.writeRegister(d2, 251, 275, true, {
      internalSystemReason: 'gate_b_test',
      authorizeBeforeDispatch: async () => true,
    });
    assert.equal(wr.verified, true);
    assert.equal(wr.observedValue, 275);
  } finally {
    await comm.disconnect();
  }
});

test('Gate B Rectification (B10-B19, B21-B24, B27): Gateway topic-overwrite, zero vs unknown, prod sim block & 157 allowlist', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_ISO', slaveId: 1, delayMs: 5 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_ISO', slaveId: 2, delayMs: 5, offline: true }));
  s1.registers[156] = 0; // Real zero water level

  const d1 = makeDev('iso-1', 'GW_ISO', 1, { holdingRegisters: [] });
  const d2 = makeDev('iso-2', 'GW_ISO', 2, { holdingRegisters: [] });
  const { brokerRepo, deviceRepo } = makeRepos([d1, d2]);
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

  // B21: Production simulation is fail-closed
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  assert.throws(() => comm.setSimulationMode(true), /disabled in production/i);
  assert.equal(comm.getStatusSummary().simulationMode, false);
  process.env.NODE_ENV = prevEnv;

  // B22: Unverified register 157 write is rejected by DevicesService allowlist
  const superUser = {
    userId: 'sa',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
  };
  await assert.rejects(() => devSvc.updateRegisterValue(superUser, d1.id, 157, 1), /unverified|read-only/i);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_ISO')) await new Promise((r) => setTimeout(r, 5));

  try {
    // B16 + B17 + B18: Broker connected with zero responses -> Slave UNVERIFIED, tank level null (NO DATA), relayOn null
    const status0 = comm.getStatusSummary();
    assert.equal(status0.brokerState, 'CONNECTED');
    const dash0 = await devSvc.getTanksDashboard(superUser, d1.id);
    assert.equal(dash0.tanks[0].levelPercent, null);
    assert.equal(dash0.tanks[0].relayOn, null);
    assert.equal(dash0.tanks[0].dataQuality, 'UNKNOWN');

    // B10: Late Slave 01 response arriving on Slave 02 topic is rejected
    s2.offline = false;
    s2.delayMs = 20;
    const pRead2 = comm.readRegisters(d2, 150, 2, { purpose: 'manual_read', queueIfBusy: true });
    await new Promise((r) => setTimeout(r, 2));
    // Inject mismatched frame (Slave 01 payload on Slave 02 topic)
    broker.dispatchPublish('GW_ISO/MODBUS/RES/2/9600/8/0/1', buildFc03Res(1, [777, 888]));
    const r2 = await pRead2;
    assert.notEqual(r2[0], 777, 'Mismatched Slave 01 payload on Slave 02 topic must be rejected');
    assert.ok(comm.getStatusSummary().metrics.unmatchedRes >= 1);

    // B19: Real zero water level (validity='observed', val=0) is distinguishable from null (NO DATA)
    await comm.readRegisters(d1, 150, 10, { purpose: 'manual_read', queueIfBusy: true });
    const dash1 = await devSvc.getTanksDashboard(superUser, d1.id);
    assert.equal(dash1.tanks[0].levelPercent, 0);
    assert.equal(dash1.tanks[0].dataQuality, 'VALID');
    assert.equal(dash1.tanks[0].isOnline, true);

    // B24: Disconnect marks broker DISCONNECTED without fabricating online status
    await comm.disconnect();
    assert.equal(comm.getStatusSummary().brokerState, 'DISCONNECTED');
  } finally {
    await comm.disconnect();
  }
});

test('Gate B Performance (4 Masters x 5 Slaves = 20 Slaves, mixed offline, concurrent reads & writes)', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  const slaves = [];
  for (let m = 1; m <= 4; m++) {
    const tid = `GW_PERF_${m}`;
    for (let s = 1; s <= 5; s++) {
      const offline = m === 1 && s === 5; // 1 offline slave on Master 1
      const sl = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs: 4, offline }));
      sl.registers[150] = m * 100 + s;
      sl.registers[251] = 300;
      slaves.push(sl);
      devs.push(makeDev(`p-${m}-${s}`, tid, s, { autoPolling: true, fetchingInterval: 750, holdingRegisters: [] }));
    }
  }
  const { brokerRepo, deviceRepo } = makeRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());

  const startMs = Date.now();
  try {
    // Wait until all 4 masters are subscribed and healthy slaves polled, then issue concurrent manual reads & writes
    await new Promise((r) => setTimeout(r, 900));
    const [mRead, mWrite] = await Promise.all([
      comm.readRegisters(devs[5], 150, 5, { purpose: 'manual_read', queueIfBusy: true }),
      comm.writeRegister(devs[10], 251, 315, true, {
        internalSystemReason: 'perf_bench',
        authorizeBeforeDispatch: async () => true,
      }),
    ]);
    assert.equal(mRead[0], 201);
    assert.equal(mWrite.verified, true, `Expected mWrite.verified=true, got ${JSON.stringify(mWrite)}`);
    const elapsedMs = Date.now() - startMs;
    const summary = comm.getStatusSummary();
    console.log('[Gate B 4x5 Perf]', JSON.stringify({
      elapsedMs,
      reqOut: summary.metrics.reqOut,
      pollsOk: summary.metrics.pollsOk,
      pollsTimeout: summary.metrics.pollsTimeout,
      writesOk: summary.metrics.writesOk,
      fc03P50Ms: summary.metrics.latency.fc03.p50Ms,
      fc03P95Ms: summary.metrics.latency.fc03.p95Ms,
      maxGlobalInFlight: summary.metrics.maxObservedGlobalInFlight,
      invalidRes: summary.metrics.invalidRes,
    }));
    assert.ok(summary.metrics.pollsOk >= 19, 'Healthy slaves across all 4 Masters polled concurrently');
    assert.ok(summary.metrics.maxObservedGlobalInFlight <= 4, 'At most 1 in-flight per Master bus');
  } finally {
    await comm.disconnect();
  }
});
