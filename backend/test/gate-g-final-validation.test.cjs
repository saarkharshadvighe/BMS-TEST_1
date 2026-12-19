'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '6000';
process.env.WRITE_TIMEOUT_MS = '5000';
process.env.POST_TIMEOUT_GUARD_MS = '250';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { RoleName } = require('../dist/common/enums/role.enum');
const { buildDataHRegisterInventory } = require('../dist/communication/register-profile');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeDev(id, topicDeviceId, slaveAddress, opts = {}) {
  return {
    id,
    towerId: opts.towerId || 't1',
    name: id,
    topicDeviceId,
    macAddress: topicDeviceId,
    slaveAddress: String(slaveAddress),
    fetchingInterval: opts.fetchingInterval ?? 250,
    dataAddress: '150',
    registerCount: 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: opts.autoPolling ?? false,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: [],
    sensorSlots: opts.sensorSlots || [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: opts.capacityLiters ?? null },
    ],
    customRegisterBank: null,
    configGeneration: 1,
    persistenceRevision: 0,
    deletedAt: null,
  };
}

function makeRepos(initialDevs) {
  const devices = new Map(initialDevs.map((d) => [d.id, d]));
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  return {
    brokerRepo: { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    deviceRepo: {
      find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
      findOne: async (q) => {
        const id = q?.where?.id;
        const d = id ? devices.get(id) : Array.from(devices.values())[0];
        return d && !d.deletedAt ? d : null;
      },
      update: async (id, patch) => { const cur = devices.get(id); if (cur) Object.assign(cur, patch); return { affected: cur ? 1 : 0 }; },
      save: async (d) => { devices.set(d.id, d); return d; },
    },
  };
}

test('Gate G Realistic Delayed Responses (100ms, 500ms, 1000ms, 2300ms, 4500ms under 6000ms timeout)', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_SLOW', slaveId: 1, delayMs: 100 }));
  s1.registers[156] = 55;
  const dev = makeDev('d-slow', 'GW_SLOW', 1);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_SLOW')) await new Promise((r) => setTimeout(r, 5));

  try {
    for (const delayMs of [100, 500, 1000, 2300, 4500]) {
      s1.delayMs = delayMs;
      const t0 = Date.now();
      const regs = await comm.readRegisters(dev, 150, 10, { purpose: 'manual_read', queueIfBusy: false });
      const elapsed = Date.now() - t0;
      assert.equal(regs[6], 55);
      assert.ok(elapsed >= delayMs - 15 && elapsed < 5900, `Delay ${delayMs}ms took ${elapsed}ms without false timeout`);
      const snap = comm.stateStore.getDeviceSnapshot(dev.id);
      assert.equal(snap.availability, 'online');
    }
  } finally {
    await comm.disconnect();
  }
});

test('Gate G G-PRE-03, G-PRE-04, Idempotency Conflict (409) & Cross-Society Command AuthZ (403)', async () => {
  // G-PRE-03: All register-profile entries distinguish DATA.h declaration from physical hardware verification
  const inv = buildDataHRegisterInventory();
  assert.ok(inv.every((r) => r.hardwareVerified === false));

  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_G1', slaveId: 1, delayMs: 5 }));
  const dev = makeDev('d-g1', 'GW_G1', 1, { capacityLiters: null });
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const devSvc = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 't1', societyId: 'soc-1', name: 'T1' }) },
    { findOne: async () => ({ id: 'soc-1', organisationId: 'o1', distributorId: 'dist-1', name: 'Soc 1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    null,
    { log: async () => {} },
    comm,
  );
  const superUser = {
    userId: 'sa-1',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
  };
  const foreignUser = {
    userId: 'u-other',
    username: 'other',
    workspace: { portal: 'society_head', assignmentId: 'a2' },
    activeAssignment: { id: 'a2', role: RoleName.SOCIETY_ADMIN, societyId: 'soc-OTHER', organisationId: 'o2', distributorId: 'dist-2' },
  };

  // G-PRE-04: Unknown capacity remains null (never 0 or 10000)
  const dash = await devSvc.getTanksDashboard(superUser, dev.id);
  assert.equal(dash.tanks[0].capacityLiters, null);
  assert.equal(dash.tanks[0].calculatedVolumeLiters, null);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_G1')) await new Promise((r) => setTimeout(r, 5));

  try {
    const wr = await comm.writeRegister(dev, 253, 85, true, {
      idempotencyKey: 'conflict-key-1',
      authorizeBeforeDispatch: async () => true,
    });
    assert.equal(wr.verified, true);

    // Same idempotencyKey with different requestedValue must throw 409 ConflictException with 0 extra FC06
    const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    await assert.rejects(
      () => comm.writeRegister(dev, 253, 90, true, {
        idempotencyKey: 'conflict-key-1',
        authorizeBeforeDispatch: async () => true,
      }),
      /different requestedValue/i,
    );
    const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06After, fc06Before);

    // Cross-society user cannot access command history
    await assert.rejects(
      () => devSvc.getDeviceCommand(foreignUser, dev.id, wr.commandId),
      /Access denied/i,
    );
  } finally {
    await comm.disconnect();
  }
});

test('Gate G 4x5 Multi-Master Benchmark (healthy, slow, offline, concurrent read/write)', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  for (let m = 1; m <= 4; m++) {
    const tid = `GW_G4X5_${m}`;
    for (let s = 1; s <= 5; s++) {
      const offline = m === 3 && s === 5;
      const delayMs = m === 2 && s === 1 ? 180 : 8;
      const sl = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs, offline }));
      sl.registers[150] = m * 100 + s;
      sl.registers[253] = 80;
      devs.push(makeDev(`g-${m}-${s}`, tid, s, { autoPolling: true, fetchingInterval: 700 }));
    }
  }
  const { brokerRepo, deviceRepo } = makeRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());

  try {
    await new Promise((r) => setTimeout(r, 1200));
    const [r4, w4] = await Promise.all([
      comm.readRegisters(devs[15], 150, 5, { purpose: 'manual_read', queueIfBusy: true }),
      comm.writeRegister(devs[16], 253, 88, true, { authorizeBeforeDispatch: async () => true }),
    ]);
    assert.equal(r4[0], 401);
    assert.equal(w4.verified, true);
    const s = comm.getStatusSummary();
    const wLat = comm.getWriteCommandLatencySummary();
    console.log('[Gate G 4x5 Benchmark]', JSON.stringify({
      reqOut: s.metrics.reqOut,
      pollsOk: s.metrics.pollsOk,
      writesOk: s.metrics.writesOk,
      maxInFlight: s.metrics.maxObservedGlobalInFlight,
      fc03P50: s.metrics.latency.fc03.p50Ms,
      fc03P95: s.metrics.latency.fc03.p95Ms,
      writeTotalP95: wLat.totalCompletion.p95Ms,
    }));
    assert.ok(s.metrics.pollsOk >= 19);
    assert.ok(s.metrics.maxObservedGlobalInFlight <= 4);
  } finally {
    await comm.disconnect();
  }
});
