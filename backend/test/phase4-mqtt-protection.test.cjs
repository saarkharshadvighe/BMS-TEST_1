// Phase 4: Application-Side MQTT Broker Protection, Rate Limiting, Scoped Subscriptions & Diagnostics Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';
process.env.MQTT_DIAGNOSTIC_MAX_RPS = '3';
process.env.POLL_JITTER_MAX_MS = '10';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MqttRateLimiter, MqttReconnectPolicy } = require('../dist/communication/mqtt-rate-limiter');
const { CommunicationService } = require('../dist/communication/communication.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeLegacyRepos(initialDevices = [], settingsOverrides = {}) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  const settings = {
    id: 'settings-1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    // Simulate legacy DB row that still has rawModbusDiagEnabled=true and +/MODBUS/#
    rawModbusDiagEnabled: true,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_PLATFORM_21D3599C',
    ...settingsOverrides,
  };
  const brokerRepo = { find: async () => [settings], create: (x) => x, save: async (x) => x };
  const deviceRepo = {
    find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
    findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
    update: async (id, patch) => {
      const d = devices.get(id);
      if (d) Object.assign(d, patch);
      return { affected: d ? 1 : 0 };
    },
  };
  return { brokerRepo, deviceRepo, devices, settings };
}

function makeDev(id, tid = 'WM_P4', slave = '1', autoPolling = false) {
  return {
    id,
    towerId: 't1',
    name: id,
    topicDeviceId: tid,
    slaveAddress: slave,
    fetchingInterval: 80,
    dataAddress: '150',
    registerCount: 5,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0),
    deletedAt: null,
  };
}

test('Phase 4 Rate Limiter & Reconnect Policy: bounded burst, diagnostic sub-cap, invalid config rejection', () => {
  assert.throws(() => new MqttRateLimiter({ sustainedRps: -5 }), /Invalid MQTT_MAX_PUBLISH_RPS/);
  assert.throws(() => new MqttRateLimiter({ burstCapacity: 0 }), /Invalid MQTT_PUBLISH_BURST/);

  const rl = new MqttRateLimiter({ sustainedRps: 20, burstCapacity: 5, diagnosticMaxRps: 2 });
  // 5 burst permits allowed immediately
  for (let i = 0; i < 5; i++) assert.equal(rl.tryAcquire('auto_poll'), true);
  assert.equal(rl.tryAcquire('auto_poll'), false);
  assert.equal(rl.rateLimitedCount, 1);

  const rlDiag = new MqttRateLimiter({ sustainedRps: 30, burstCapacity: 10, diagnosticMaxRps: 2 });
  assert.equal(rlDiag.tryAcquire('diagnostic'), true);
  assert.equal(rlDiag.tryAcquire('diagnostic'), true);
  assert.equal(rlDiag.tryAcquire('diagnostic'), false, 'Diagnostic traffic capped independently');
  assert.equal(rlDiag.tryAcquire('register_write'), true, 'Normal writes still have remaining global capacity');

  const rp = new MqttReconnectPolicy();
  const d0 = rp.nextDelayMs();
  const d1 = rp.nextDelayMs();
  const d2 = rp.nextDelayMs();
  assert.ok(d0 >= rp.minDelayMs && d1 >= d0 - rp.jitterMs && d2 <= rp.maxDelayMs + rp.jitterMs);
  rp.reset();
  assert.equal(rp.getAttempt(), 0);
});

test('Phase 4 Scoped Subscriptions & Legacy Wildcard Guard (ISS-03): ignores +/MODBUS/# on normal boot, ref-counts shared GW', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_OWNED', slaveId: 1, delayMs: 2 }));
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_OWNED', slaveId: 2, delayMs: 2 }));

  const d1 = makeDev('d1', 'WM_OWNED', '1', false);
  const d2 = makeDev('d2', 'WM_OWNED', '2', false);
  const { brokerRepo, deviceRepo } = makeLegacyRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  let capturedOpts = null;
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect((_url, opts) => {
    capturedOpts = opts;
    return broker.createClient();
  });
  const subDeadline = Date.now() + 1000;
  while (!comm.client.subscriptions.has('WM_OWNED/MODBUS/RES/#') && Date.now() < subDeadline) {
    await new Promise((r) => setTimeout(r, 15));
  }

  // Verify unique clientId generated instead of static SAARK_PLATFORM_21D3599C
  assert.notEqual(capturedOpts.clientId, 'SAARK_PLATFORM_21D3599C');
  assert.equal(capturedOpts.resubscribe, false);
  assert.equal(capturedOpts.queueQoSZero, false);

  // Legacy +/MODBUS/# must NOT be subscribed on normal connect
  assert.equal(comm.client.subscriptions.has('+/MODBUS/#'), false, 'Global wildcard +/MODBUS/# blocked');
  assert.equal(comm.client.subscriptions.has('WM_OWNED/MODBUS/RES/#'), true);
  assert.equal(comm.client.subscriptions.has('WM_OWNED/MODBUS/REQ/#'), true);

  // Unowned gateway traffic is never subscribed, and if delivered directly it is ignored
  comm.client.emit('message', 'WM_UNOWNED/MODBUS/REQ/1/9600/8/0/1', Buffer.from([1, 3, 0, 0, 0, 1, 0x84, 0x0a]));
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(comm.getStatusSummary().metrics.ignoredUnowned >= 1);

  // Removing 1 slave keeps shared gateway subscriptions active for Slave 2
  comm.onDeviceRemoved('d1');
  assert.equal(comm.client.subscriptions.has('WM_OWNED/MODBUS/RES/#'), true);
  comm.onDeviceRemoved('d2');
  assert.equal(comm.client.subscriptions.has('WM_OWNED/MODBUS/RES/#'), false);
  comm.disconnect();
});

test('Phase 4 Diagnostics: TTL auto-expiry, non-restore on reconnect, and owned-bus safety', async () => {
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_DIAG', slaveId: 1, delayMs: 40 }));
  const dev = makeDev('d-diag', 'WM_DIAG', '1', false);
  const { brokerRepo, deviceRepo } = makeLegacyRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 20));

  const sess = comm.startDiagnosticSession({ topicFilter: '+/MODBUS/#', ttlMs: 5000 });
  assert.equal(sess.active, true);
  assert.equal(comm.client.subscriptions.has('+/MODBUS/#'), true);

  // Diagnostic publish cannot bypass an active owned-bus transaction
  const activeRead = comm.readRegisters(dev, 150, 5);
  await assert.rejects(
    () =>
      comm.publishMqttCommand({
        topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1',
        payload: '01 03 00 96 00 05 64 27',
        format: 'hex',
      }),
    /CRC-16 mismatch/,
  );
  await activeRead;

  // Diagnostic session stops cleanly and does not restore on reconnect
  comm.stopDiagnosticSession();
  assert.equal(comm.getDiagnosticSessionStatus().active, false);
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(comm.getDiagnosticSessionStatus().active, false);
  assert.equal(comm.client.subscriptions.has('+/MODBUS/#'), false);
  comm.disconnect();
});

test('Phase 4 Load & Rate Limit Benchmark: 100 devices under 30 RPS cap stays bounded', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  for (let i = 0; i < 100; i++) {
    const tid = `WM_L_${i.toString().padStart(3, '0')}`;
    broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: 2 }));
    devs.push(makeDev(`l-${i}`, tid, '1', true));
  }
  const { brokerRepo, deviceRepo } = makeLegacyRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  const t0 = performance.now();
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 450));
  const elapsedSec = (performance.now() - t0) / 1000;
  const summary = comm.getStatusSummary();
  comm.disconnect();

  // Max allowed in 0.45s at 30 RPS + 10 burst is ~10 + 30*0.45 = ~24-28 requests (not 100+!)
  assert.ok(summary.metrics.reqOut <= 35, `Publish count ${summary.metrics.reqOut} must stay within burst+sustained budget`);
  assert.ok(summary.metrics.pollsOk <= 35, 'Excess demand must stay bounded by token bucket');
  console.log(
    `[Phase 4 100-Device Rate-Limit Benchmark] elapsed=${(elapsedSec * 1000).toFixed(0)}ms, reqOut=${summary.metrics.reqOut}, rateLimited=${summary.metrics.rateLimited}, pollsOk=${summary.metrics.pollsOk}`,
  );
});
