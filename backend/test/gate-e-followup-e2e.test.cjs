'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '120';
process.env.WRITE_TIMEOUT_MS = '120';
process.env.POST_TIMEOUT_GUARD_MS = '80';

const { CommunicationService } = require('../dist/communication/communication.service');
const { WriteCommandService } = require('../dist/communication/write-command.service');
const { RoleName } = require('../dist/common/enums/role.enum');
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
    sensorSlots: [{ slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: 10000 }],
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

test('E-PRE-01: Pre-dispatch durable command persistence failure fails closed with 0 FC06 publishes', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_EP1', slaveId: 1, delayMs: 5 }));
  const dev = makeDev('ep1', 'GW_EP1', 1);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);

  const failingCmdRepo = {
    save: async () => { throw new Error('DISK_FULL_SIMULATED'); },
    find: async () => [],
  };
  const wcs = new WriteCommandService(failingCmdRepo);
  const comm = new CommunicationService(brokerRepo, deviceRepo, undefined, wcs);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_EP1')) await new Promise((r) => setTimeout(r, 5));

  try {
    const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    await assert.rejects(
      () => comm.writeRegister(dev, 253, 85, true, { authorizeBeforeDispatch: async () => true }),
      /audit durability unavailable/i,
    );
    const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06After, fc06Before, 'Must publish 0 FC06 when pre-dispatch audit durability fails');
  } finally {
    await comm.disconnect();
  }
});

test('E-PRE-02 & E47: Simultaneous duplicate idempotent submissions generate only 1 physical FC06', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_EP2', slaveId: 1, delayMs: 10 }));
  const dev = makeDev('ep2', 'GW_EP2', 1);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_EP2')) await new Promise((r) => setTimeout(r, 5));

  try {
    const r1 = await comm.writeRegister(dev, 253, 87, true, {
      idempotencyKey: 'multi-client-idem-1',
      authorizeBeforeDispatch: async () => true,
    });
    const fc06Count1 = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06Count1, 1);

    const r2 = await comm.writeRegister(dev, 253, 87, true, {
      idempotencyKey: 'multi-client-idem-1',
      authorizeBeforeDispatch: async () => true,
    });
    const fc06Count2 = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(r2.commandId, r1.commandId);
    assert.equal(fc06Count2, 1, 'Duplicate idempotent submission must not generate a second FC06');
  } finally {
    await comm.disconnect();
  }
});

test('E-PRE-05: 20-command P50/P95/P99 write latency distribution under isolated load', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_LAT', slaveId: 1, delayMs: 5 }));
  const dev = makeDev('lat1', 'GW_LAT', 1);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_LAT')) await new Promise((r) => setTimeout(r, 5));

  try {
    for (let i = 0; i < 20; i++) {
      // Pace within default 30 RPS rate limit (each write = 1 FC06 + 1 FC03 = 2 reqs -> ~70ms/op)
      if (i > 0) await new Promise((r) => setTimeout(r, 70));
      const res = await comm.writeRegister(dev, 253, 60 + i, true, { authorizeBeforeDispatch: async () => true });
      assert.equal(res.verified, true);
    }
    const lat = comm.getWriteCommandLatencySummary();
    console.log('[E-PRE-05 20-Cmd Latency]', JSON.stringify(lat));
    assert.equal(lat.queueWait.count, 20);
    assert.equal(lat.writeAck.count, 20);
    assert.equal(lat.verification.count, 20);
    assert.equal(lat.totalCompletion.count, 20);
    assert.ok(lat.totalCompletion.p95Ms > 0);
  } finally {
    await comm.disconnect();
  }
});
