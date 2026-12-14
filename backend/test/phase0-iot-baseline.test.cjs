// Phase 0: Baseline, Isolation Guards & Confirmed-Defect Regression Suite
// Strictly isolated: uses MockMqttBroker + in-memory/mocked repositories.
// NEVER touches network.saark.in:1884 or saark_bms.sqlite.
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_AUTO_CONNECT = 'true';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { matchModbusResponse, buildModbusRtuReadBytes } = require('../dist/communication/modbus-raw');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function createInMemoryRepos(initialDevices = []) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  let settings = {
    id: 'settings-1',
    mqttHost: 'network.saark.in',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_TEST_CLIENT',
  };

  const brokerRepo = {
    find: async () => [settings],
    create: (x) => x,
    save: async (x) => {
      settings = { ...x };
      return settings;
    },
  };

  const deviceRepo = {
    find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
    findOne: async ({ where }) => {
      const d = devices.get(where.id);
      if (!d || d.deletedAt) return null;
      return { ...d };
    },
    update: async (id, patch) => {
      const d = devices.get(id);
      if (d) Object.assign(d, patch);
      return { affected: d ? 1 : 0 };
    },
    save: async (d) => {
      devices.set(d.id, { ...d });
      return d;
    },
    _store: devices,
  };

  return { brokerRepo, deviceRepo, devices };
}

async function waitConnected(comm, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (!comm.isHardwareConnected()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for MockMqttClient connect');
    await new Promise((r) => setTimeout(r, 5));
  }
}

function makeDevice(overrides = {}) {
  return {
    id: 'dev-1',
    towerId: 'tower-1',
    name: 'Test Controller 1',
    macAddress: 'AA:BB:CC:DD:EE:01',
    topicDeviceId: 'WM_AABBCCDDEE01',
    slaveAddress: '1',
    fetchingInterval: 200,
    dataAddress: '150',
    registerCount: 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: true,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0),
    sensorSlots: [],
    deletedAt: null,
    ...overrides,
  };
}

test('Phase 0 Guard: blocks production broker and skips onModuleInit auto-connect in test mode', async () => {
  const { brokerRepo, deviceRepo } = createInMemoryRepos([]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  await comm.onModuleInit();
  assert.equal(comm.isHardwareConnected(), false, 'onModuleInit must not auto-connect in test mode');

  await assert.rejects(
    () => comm.updateBrokerSettings({ mqttHost: 'network.saark.in' }),
    /Blocked production\/external MQTT broker/,
  );

  process.env.MQTT_HOST = 'network.saark.in';
  await assert.rejects(
    () => comm.connect(() => { throw new Error('Should not create client'); }),
    /Blocked production\/external MQTT broker/,
  );
  delete process.env.MQTT_HOST;
  comm.disconnect();
});

test('Phase 0 Baseline: FC03 read, FC06 write + read-back, multi-gateway isolation & metrics', async () => {
  const broker = new MockMqttBroker();
  const slaveA = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GW_A', slaveId: 1, delayMs: 5 }));
  const slaveB = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GW_B', slaveId: 1, delayMs: 5 }));
  slaveA.registers[155] = 77;
  slaveB.registers[155] = 33;

  const devA = makeDevice({ id: 'dev-a', topicDeviceId: 'WM_GW_A', slaveAddress: '1', autoPolling: false });
  const devB = makeDevice({ id: 'dev-b', topicDeviceId: 'WM_GW_B', slaveAddress: '1', autoPolling: false });
  const { brokerRepo, deviceRepo, devices } = createInMemoryRepos([devA, devB]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await waitConnected(comm);

  const t0 = performance.now();
  const [regsA, regsB] = await Promise.all([
    comm.readRegisters(devA, 150, 10),
    comm.readRegisters(devB, 150, 10),
  ]);
  const fc03Ms = performance.now() - t0;

  assert.equal(regsA[5], 77);
  assert.equal(regsB[5], 33);
  assert.equal(comm.getAuthoritativeSnapshot(devA).registers[155], 77);
  assert.equal(comm.getAuthoritativeSnapshot(devB).registers[155], 33);
  await comm.flushDeviceState('dev-a');
  await comm.flushDeviceState('dev-b');
  assert.equal(devices.get('dev-a').holdingRegisters[155], 77);
  assert.equal(devices.get('dev-b').holdingRegisters[155], 33);

  const w0 = performance.now();
  const wRes = await comm.writeRegister(devA, 251, 350, true, { internalSystemReason: 'phase0_test' });
  const fc06Ms = performance.now() - w0;
  assert.equal(wRes.status, 'verified');
  assert.equal(slaveA.registers[251], 350);
  assert.equal(slaveB.registers[251], 0);

  console.log(
    `[Baseline Metrics] Concurrent FC03(10 regs x 2 GW)=${fc03Ms.toFixed(1)}ms, FC06+ReadBack=${fc06Ms.toFixed(1)}ms`,
  );
  comm.disconnect();
});

test('Phase 0 Baseline: Dashboard GET /tanks & /registers generate 0 MQTT publishes across 10 viewers', async () => {
  const broker = new MockMqttBroker();
  const dev = makeDevice({ id: 'dev-ui', autoPolling: false });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await waitConnected(comm);

  const ds = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1' }) },
    { findOne: async () => ({ id: 'org-1', distributorId: 'dist-1' }) },
    { findOne: async () => ({ id: 'dist-1' }) },
    { transaction: async (fn) => fn({}) },
    { log: async () => {} },
    comm,
  );

  const superUser = {
    userId: 'u1',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: 'super_admin', isEnabled: true },
    assignments: [{ id: 'a1', role: 'super_admin', isEnabled: true }],
  };
  const beforeMsgs = broker.publishedMessages.length;
  await Promise.all(
    Array.from({ length: 10 }, () => Promise.all([
      ds.getTanksDashboard(superUser, 'dev-ui'),
      ds.getRegistersDebug(superUser, 'dev-ui'),
    ])),
  );
  const afterMsgs = broker.publishedMessages.length;
  assert.equal(afterMsgs - beforeMsgs, 0, 'Dashboard GET calls must trigger 0 MQTT publishes');
  comm.disconnect();
});

test('Phase 2 Resolved ISS-01: Multi-slave sharing one gateway both receive fair polling', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_SHARED', slaveId: 1, delayMs: 2 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_SHARED', slaveId: 2, delayMs: 2 }));

  const d1 = makeDevice({ id: 'd1', topicDeviceId: 'WM_SHARED', slaveAddress: '1', fetchingInterval: 50 });
  const d2 = makeDevice({ id: 'd2', topicDeviceId: 'WM_SHARED', slaveAddress: '2', fetchingInterval: 50 });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  process.env.POLL_JITTER_MAX_MS = '20';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 320));
  comm.disconnect();
  delete process.env.POLL_JITTER_MAX_MS;

  assert.ok(s1.reqCount > 0, 'Slave 1 should be polled');
  assert.ok(s2.reqCount > 0, 'RESOLVED ISS-01: Slave 2 on same gateway receives fair polling');
});

test('Phase 1 Resolved ISS-02: FC06 queued while FC03 is inFlight dispatches automatically', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_STRAND', slaveId: 1, delayMs: 25 }));
  const dev = makeDevice({ id: 'd-strand', topicDeviceId: 'WM_STRAND', autoPolling: false });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await waitConnected(comm);

  const readPromise = comm.readRegisters(dev, 150, 5);
  const wStart = performance.now();
  const writePromise = comm.writeRegister(dev, 251, 123, true, { internalSystemReason: 'phase0_test' });

  await readPromise;
  const wRes = await writePromise;
  const totalWriteMs = performance.now() - wStart;

  assert.equal(wRes.status, 'verified');
  assert.equal(wRes.value, 123);
  assert.equal(slave.registers[251], 123);
  console.log(`[Phase 1 Metrics] Queued FC06+ReadBack after active FC03=${totalWriteMs.toFixed(1)}ms`);
  comm.disconnect();
});

test('Phase 3 Resolved ISS-04: Slow FC03 preserves concurrent register mutation via DeviceStateStore', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_RACE', slaveId: 1, delayMs: 80 }));
  slave.registers[150] = 42;
  const dev = makeDevice({ id: 'd-race', topicDeviceId: 'WM_RACE', autoPolling: false });
  const { brokerRepo, deviceRepo, devices } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await waitConnected(comm);

  const slowRead = comm.readRegisters(dev, 150, 5);
  // Concurrent mutation to register 251 while slowRead is inFlight
  comm.applyLocalRegisterPatch(dev, { 251: 999 });

  await slowRead;
  await comm.flushDeviceState('d-race');
  assert.equal(
    devices.get('d-race').desiredRegisters[251],
    999,
    'RESOLVED ISS-04 + B-05: Concurrent local desired config 251=999 preserved alongside FC03 [150..154]',
  );
  assert.equal(
    devices.get('d-race').holdingRegisters[251],
    0,
    'B-05: Local desired config does not overwrite observed holdingRegisters[251]',
  );
  assert.equal(devices.get('d-race').holdingRegisters[150], 42);
  comm.disconnect();
});

test('Phase 0 Known Defect ISS-14: Late FC03 response of identical slave/qty matches new transaction', () => {
  const lateFrame = buildModbusRtuReadBytes(1, 3, 150, 5);
  // Build a valid FC03 response for qty=5 (different data)
  const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');
  const bytes = [1, 3, 10, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5];
  const crc = computeModbusCrc16(bytes);
  bytes.push(crc & 0xff, (crc >> 8) & 0xff);
  const { decodeModbusRtuResponse } = require('../dist/communication/modbus-raw');
  const decoded = decodeModbusRtuResponse(Buffer.from(bytes));

  assert.ok(lateFrame.length === 8);
  const matched = matchModbusResponse(1, decoded, { slaveId: 1, functionCode: 3, quantityOrValue: 5 });
  assert.equal(matched, true, 'CONFIRMED LIMITATION ISS-14: Matcher cannot distinguish two qty=5 reads without guard/gen');
});

test('Phase 2 Resolved ISS-19: Active range poll is preserved and safely restored after reconnect', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_RP', slaveId: 1, delayMs: 2 }));
  const dev = makeDevice({ id: 'd-rp', topicDeviceId: 'WM_RP', autoPolling: false });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await waitConnected(comm);

  await comm.startRangePolling(dev, 0, 200, 1000);
  assert.equal(comm.getRangePollingStatus('d-rp').active, true);

  await comm.connect(() => broker.createClient());
  await waitConnected(comm);
  assert.equal(
    comm.getRangePollingStatus('d-rp').active,
    true,
    'RESOLVED ISS-19: Active range poll intent restores after reconnect',
  );
  await comm.stopRangePolling(dev);
  assert.equal(comm.getRangePollingStatus('d-rp').active, false);
  comm.disconnect();
});
