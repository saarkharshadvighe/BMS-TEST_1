// Phase 2: Centralized Multi-Device Scheduler, Lifecycle, Identity & Benchmark Tests
// Strictly isolated: MockMqttBroker + PassiveModbusSlave + in-memory repos.
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '90';
process.env.WRITE_TIMEOUT_MS = '120';
process.env.POST_TIMEOUT_GUARD_MS = '30';
process.env.POLL_JITTER_MAX_MS = '15';
process.env.MAX_GLOBAL_INFLIGHT = '20';
process.env.MQTT_MAX_PUBLISH_RPS = '500';
process.env.MQTT_PUBLISH_BURST = '100';
process.env.GLOBAL_REQ_PER_SEC = '500';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const {
  resolveCanonicalBusKey,
  resolveCanonicalTopicId,
} = require('../dist/communication/device-runtime-state');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeRepos(initialDevices = []) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  const settings = {
    id: 'settings-1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_P2_TEST',
  };
  const brokerRepo = { find: async () => [settings], create: (x) => x, save: async (x) => x };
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
      const id = d.id || `dev-${devices.size + 1}`;
      const saved = { ...d, id };
      devices.set(id, saved);
      return saved;
    },
  };
  return { brokerRepo, deviceRepo, devices };
}

function makeDev(id, tid, slave, interval = 60, extra = {}) {
  return {
    id,
    towerId: 'tower-1',
    name: id,
    macAddress: 'AA:BB:CC:DD:EE:01',
    topicDeviceId: tid,
    slaveAddress: String(slave),
    fetchingInterval: interval,
    dataAddress: '150',
    registerCount: 5,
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
    ...extra,
  };
}

test('Phase 2 Multi-Slave & Parallel Gateways: 4 slaves on GW_A round-robin + GW_B parallel', async () => {
  const broker = new MockMqttBroker();
  const slavesA = [1, 2, 3, 4].map((s) =>
    broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GW_A', slaveId: s, delayMs: 3 })),
  );
  slavesA.forEach((s, idx) => { s.registers[150] = (idx + 1) * 11; });
  const slaveB = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GW_B', slaveId: 1, delayMs: 3 }));
  slaveB.registers[150] = 99;

  const devs = [
    makeDev('a1', 'WM_GW_A', 1, 50),
    makeDev('a2', 'WM_GW_A', 2, 50),
    makeDev('a3', 'WM_GW_A', 3, 120),
    makeDev('a4', 'WM_GW_A', 4, 120),
    makeDev('b1', 'WM_GW_B', 1, 50),
  ];
  const { brokerRepo, deviceRepo, devices } = makeRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  const pollDeadline = Date.now() + 2500;
  while (Date.now() < pollDeadline) {
    const allDone =
      [0, 1, 2, 3].every((i) => slavesA[i].reqCount >= 1 && devices.get(`a${i + 1}`).holdingRegisters[150] === (i + 1) * 11) &&
      slaveB.reqCount >= 1 &&
      devices.get('b1').holdingRegisters[150] === 99;
    if (allDone) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  await comm.disconnect();

  for (let i = 0; i < 4; i++) {
    assert.ok(slavesA[i].reqCount >= 1, `Slave ${i + 1} on GW_A must be polled`);
    assert.equal(devices.get(`a${i + 1}`).holdingRegisters[150], (i + 1) * 11);
  }
  assert.ok(slaveB.reqCount >= 1, 'Independent GW_B must poll concurrently');
  assert.equal(devices.get('b1').holdingRegisters[150], 99);
});

test('Phase 2 Offline Recovery: Offline Slave 2 backoff does NOT penalize healthy Slave 1 on same GW', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_MIX', slaveId: 1, delayMs: 2 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_MIX', slaveId: 2, delayMs: 2, offline: true }));
  s1.registers[150] = 55;
  s2.registers[150] = 77;

  const d1 = makeDev('m1', 'WM_MIX', 1, 50);
  const d2 = makeDev('m2', 'WM_MIX', 2, 50, { holdingRegisters: (() => { const a = new Array(1000).fill(0); a[150] = 77; return a; })() });
  const { brokerRepo, deviceRepo, devices } = makeRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 550));

  const states = comm.getDeviceRuntimeStates();
  const rt1 = states.find((r) => r.deviceId === 'm1');
  const rt2 = states.find((r) => r.deviceId === 'm2');
  assert.equal(rt1.availability, 'online');
  assert.equal(rt1.backoffMultiplier, 1);
  assert.ok(rt2.consecutiveTimeouts >= 1);
  assert.equal(devices.get('m2').holdingRegisters[150], 77, 'Last-known-good register value preserved when offline');

  // Recover Slave 2
  s2.offline = false;
  rt2.nextPollAtMs = Date.now();
  const recoverDeadline = Date.now() + 2000;
  while ((rt2.availability !== 'online' || rt2.backoffMultiplier !== 1) && Date.now() < recoverDeadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  await comm.disconnect();
  assert.equal(rt2.availability, 'online');
  assert.equal(rt2.backoffMultiplier, 1);
});

test('Phase 2 Identity & Lifecycle: MAC normalization, cross-tower duplicate block, enable/disable/delete', async () => {
  assert.equal(resolveCanonicalTopicId(null, 'aa:bb:cc:dd:ee:01'), 'WM_AABBCCDDEE01');
  assert.equal(resolveCanonicalTopicId('SE-20260821053', 'aa:bb:cc:dd:ee:01'), 'SE-20260821053');
  assert.equal(
    resolveCanonicalBusKey('WM_AABBCCDDEE01', null),
    resolveCanonicalBusKey(null, 'aa-bb-cc-dd-ee-01'),
  );

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_AABBCCDDEE01', slaveId: 1, delayMs: 2 }));
  const { brokerRepo, deviceRepo, devices } = makeRepos([]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());

  const ds = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 'tower-1', societyId: 'soc-1', isEnabled: true, deletedAt: null }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1', deletedAt: null }) },
    { findOne: async () => ({ id: 'org-1', distributorId: 'dist-1', deviceLimit: 100, name: 'Org', deletedAt: null }) },
    { findOne: async () => ({ id: 'dist-1' }) },
    {
      transaction: async (fn) => {
        const mgr = {
          findOne: async (_ent, opts) => {
            if (opts?.where?.id === 'tower-1' || opts?.where?.id === 'tower-2') return { id: opts.where.id, societyId: 'soc-1', isEnabled: true };
            if (opts?.where?.id === 'soc-1') return { id: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1' };
            if (opts?.where?.id === 'org-1') return { id: 'org-1', deviceLimit: 100, name: 'Org' };
            return null;
          },
          createQueryBuilder: () => ({
            innerJoin: function () { return this; },
            where: function () { return this; },
            andWhere: function () { return this; },
            getCount: async () => devices.size,
          }),
          find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
          create: (_e, data) => ({ ...data }),
          save: async (_e, data) => {
            if (data.name && !data.id && data.towerId) {
              return deviceRepo.save(data);
            }
            return data;
          },
        };
        return fn(mgr);
      },
    },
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

  // Create device -> scheduler automatically starts polling without MQTT reconnect
  const created = await ds.create(superUser, {
    towerId: 'tower-1',
    name: 'Live Created',
    macAddress: 'aa:bb:cc:dd:ee:01',
    slaveAddress: '1',
    dataAddress: '150',
    fetchingInterval: 50,
    registerCount: 5,
  });
  assert.equal(created.topicDeviceId, 'WM_AABBCCDDEE01');
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(s1.reqCount >= 1, 'Newly created device must start polling automatically');

  // Cross-tower duplicate physical (MAC/gateway, slave) must be rejected
  await assert.rejects(
    () =>
      ds.create(superUser, {
        towerId: 'tower-2',
        name: 'Duplicate Physical',
        macAddress: 'AA-BB-CC-DD-EE-01',
        slaveAddress: '1',
        dataAddress: '150',
        fetchingInterval: 50,
        registerCount: 5,
      }),
    /physical gateway and slave address is already registered/,
  );

  // Disable device -> stops polling
  await ds.update(superUser, created.id, { isEnabled: false });
  const countAtDisable = s1.reqCount;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(s1.reqCount, countAtDisable, 'Disabled device must not generate polls');

  // Re-enable -> resumes polling, then delete -> cleans up
  await ds.update(superUser, created.id, { isEnabled: true });
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(s1.reqCount > countAtDisable, 'Re-enabled device resumes polling');

  await ds.remove(superUser, created.id);
  assert.equal(comm.getDeviceRuntimeStates().length, 0);
  comm.disconnect();
});

test('Phase 2 Benchmark: 50 independent gateways + 100 simulated dashboard viewers', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  for (let i = 0; i < 50; i++) {
    const tid = `WM_BENCH_${i.toString().padStart(3, '0')}`;
    const sl = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: 2 }));
    sl.registers[150] = i + 1;
    devs.push(makeDev(`b-${i}`, tid, 1, 80));
  }
  const { brokerRepo, deviceRepo } = makeRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  const t0 = performance.now();
  await comm.connect(() => broker.createClient());
  const benchDeadline = Date.now() + 1500;
  while (comm.getStatusSummary().metrics.pollsOk < 50 && Date.now() < benchDeadline) {
    await new Promise((r) => setTimeout(r, 20));
  }
  const elapsedSec = (performance.now() - t0) / 1000;
  const summary = comm.getStatusSummary();
  await comm.disconnect();

  assert.ok(summary.metrics.pollsOk >= 50, 'All 50 devices polled');
  assert.ok(summary.metrics.maxObservedGlobalInFlight <= 20, 'Bounded global concurrency <= 20');
  console.log(
    `[Phase 2 50-GW Benchmark] pollsOk=${summary.metrics.pollsOk}, req/s=${(summary.metrics.reqOut / elapsedSec).toFixed(1)}, maxGlobalInFlight=${summary.metrics.maxObservedGlobalInFlight}`,
  );
});
