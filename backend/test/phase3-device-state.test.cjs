// Phase 3: Authoritative DeviceStateStore, Atomic Updates, Persistence Recovery & Multi-User Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.DB_PERSIST_BATCH_MS = '5';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DeviceStateStore } = require('../dist/communication/device-state.store');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeDev(id, tid = 'WM_S1', slave = '1') {
  const regs = new Array(1000).fill(0);
  regs[251] = 300;
  return {
    id,
    towerId: 'tower-1',
    name: id,
    topicDeviceId: tid,
    slaveAddress: slave,
    fetchingInterval: 5000,
    dataAddress: '150',
    registerCount: 5,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: false,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: regs,
    sensorSlots: [],
    deletedAt: null,
  };
}

test('Phase 3 Atomic Store: range merge, out-of-order rejection, validity & unchanged-write skip', async () => {
  const store = new DeviceStateStore(5);
  let persistCalls = 0;
  store.setPersister(async () => { persistCalls += 1; });

  const dev = makeDev('d1');
  const st = store.initializeDeviceState(dev, 1);
  assert.equal(st.validity[251], 'persisted', 'Hydrated register must be persisted, not observed');
  assert.equal(st.lastSuccessAtMs, null, 'Startup hydration must not fabricate lastSuccessAtMs');

  const events = [];
  const unsub = store.onStateChange((ev) => events.push(ev));

  // Apply FC03 on 150..152
  const seq1 = store.nextObservationSeq();
  const seq2 = store.nextObservationSeq();
  const r2 = store.applyReadResponse({ deviceId: 'd1', startAddr: 150, values: [10, 20, 30], configGeneration: 1, observationSeq: seq2 });
  assert.deepEqual(r2.changedAddresses, [150, 151, 152]);
  assert.equal(store.getDeviceSnapshot('d1').registers[251], 300, 'Unrelated register 251 preserved');
  assert.equal(store.getDeviceSnapshot('d1').validity[150], 'observed');
  assert.equal(store.getDeviceSnapshot('d1').validity[251], 'persisted', 'Partial read does not mark 251 observed');

  // Out-of-order older observation must be rejected
  const staleRes = store.applyReadResponse({ deviceId: 'd1', startAddr: 150, values: [999, 999, 999], configGeneration: 1, observationSeq: seq1 });
  assert.equal(staleRes, null);
  assert.equal(store.getDeviceSnapshot('d1').registers[150], 10);

  await store.flushDeviceState('d1');
  const callsAfterFirst = persistCalls;

  // Identical read updates freshness/lastSuccessAtMs in RAM without triggering extra SQLite write
  const seq3 = store.nextObservationSeq();
  const prevSuccess = store.getDeviceSnapshot('d1').lastSuccessAtMs;
  await new Promise((r) => setTimeout(r, 10));
  const unchanged = store.applyReadResponse({ deviceId: 'd1', startAddr: 150, values: [10, 20, 30], configGeneration: 1, observationSeq: seq3 });
  assert.deepEqual(unchanged.changedAddresses, []);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(persistCalls, callsAfterFirst, 'Unchanged register values avoid unnecessary SQLite write');
  assert.ok(store.getDeviceSnapshot('d1').lastSuccessAtMs >= prevSuccess);
  assert.ok(events.length >= 2);
  unsub();
});

test('Phase 3 Persistence Recovery: revision race guard and bounded retry after SQLite error', async () => {
  const store = new DeviceStateStore(0);
  let failOnce = true;
  let resolveSlowPersist;
  let persistCount = 0;

  store.setPersister(async (_id, patch) => {
    persistCount += 1;
    if (failOnce) {
      failOnce = false;
      throw new Error('SQLITE_BUSY: database locked');
    }
    if (persistCount === 2) {
      await new Promise((r) => { resolveSlowPersist = r; });
    }
    lastSavedPatch = patch;
  });

  let lastSavedPatch = null;
  store.initializeDeviceState(makeDev('d-rec'), 1);
  store.applyReadResponse({
    deviceId: 'd-rec',
    startAddr: 150,
    values: [111],
    configGeneration: 1,
    observationSeq: store.nextObservationSeq(),
  });

  // First flush fails -> state stays dirty & records error
  const ok1 = await store.flushDeviceState('d-rec');
  assert.equal(ok1, false);
  assert.equal(store.getDeviceSnapshot('d-rec').persistencePending, true);
  assert.match(store.getDeviceSnapshot('d-rec').persistenceError, /SQLITE_BUSY/);

  // Second flush starts (slow) -> mutate reg 151 while slow write is inFlight!
  const flushP = store.flushDeviceState('d-rec');
  await new Promise((r) => setTimeout(r, 10));
  store.applyReadResponse({
    deviceId: 'd-rec',
    startAddr: 151,
    values: [222],
    configGeneration: 1,
    observationSeq: store.nextObservationSeq(),
  });
  resolveSlowPersist();
  await flushP;
  await new Promise((r) => setTimeout(r, 30));

  // Must have flushed the newer revision containing 151=222!
  assert.equal(lastSavedPatch.holdingRegisters[151], 222);
  assert.equal(store.getDeviceSnapshot('d-rec').persistencePending, false);
});

test('Phase 3 Multi-User & Simulation Isolation: 500 viewers generate 0 MQTT, immutable snapshots', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_MU', slaveId: 1, delayMs: 2 }));
  slave.registers[156] = 64;
  const dev = makeDev('dev-mu', 'WM_MU');
  const devices = new Map([[dev.id, dev]]);
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '+/MODBUS/#', clientId: 'SAARK_P3' };
  const brokerRepo = { find: async () => [settings], create: (x) => x, save: async (x) => x };
  const deviceRepo = {
    find: async () => Array.from(devices.values()),
    findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
    update: async (id, patch) => { Object.assign(devices.get(id), patch); return { affected: 1 }; },
  };
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 20));
  await comm.readRegisters(dev, 150, 10);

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

  // Simulation values must NOT mutate authoritative hardware store
  comm.setSimulationMode(true);
  const simRes = await ds.getRegistersDebug(superUser, 'dev-mu');
  comm.setSimulationMode(false);
  const hwSnap = comm.getAuthoritativeSnapshot(dev);
  assert.equal(hwSnap.registers[156], 64);

  // Immutable snapshot: mutating returned array must not mutate store
  simRes.registers[156] = 12345;
  assert.equal(comm.getAuthoritativeSnapshot(dev).registers[156], 64);

  // 500 concurrent dashboard viewers -> 0 MQTT publishes
  const beforeMsgs = broker.publishedMessages.length;
  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: 500 }, () => ds.getRegistersDebug(superUser, 'dev-mu')),
  );
  const apiMs = performance.now() - t0;
  assert.equal(broker.publishedMessages.length, beforeMsgs);
  console.log(`[Phase 3 Metrics] 500 concurrent GET /registers=${apiMs.toFixed(1)}ms, extraMqtt=0`);
  comm.disconnect();
});
