require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  computeGatewayCapacity,
  computeNextDueTimeMs,
} = require('../dist/communication/bus-scheduler');
const {
  buildDeviceRuntimeState,
  recordDeviceRttSample,
} = require('../dist/communication/device-runtime-state');

function makeRt(id, slave, fetchingInterval, rtt = null, availability = 'online') {
  const dev = {
    id,
    name: `Slave ${slave}`,
    towerId: 't1',
    macAddress: 'SE-2026120105',
    topicDeviceId: 'SE-2026120105',
    slaveAddress: String(slave),
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    dataAddress: '150',
    registerCount: 100,
    fetchingInterval,
    autoPolling: true,
    isEnabled: true,
    configGeneration: 1,
  };
  const rt = buildDeviceRuntimeState(undefined, dev, Date.now(), 0);
  rt.availability = availability;
  if (rtt !== null) {
    recordDeviceRttSample(rt, rtt);
    recordDeviceRttSample(rt, rtt);
    recordDeviceRttSample(rt, rtt);
    rt.averageRttMs = rtt;
  }
  return rt;
}

test('Phase D: computeGatewayCapacity detects 10-slave overload at 20s and recommends feasible interval', () => {
  const slaves = [];
  for (let i = 1; i <= 10; i++) {
    slaves.push(makeRt(`d-${i}`, i, 20000, 2300, 'online'));
  }
  const overloaded = computeGatewayCapacity(slaves, { interRequestDelayMs: 300, targetUtilization: 0.7 });
  assert.equal(overloaded.enabledAutoPollCount, 10);
  assert.equal(overloaded.overloaded, true);
  assert.ok(overloaded.utilization > 1.0, `Expected utilization > 1.0, got ${overloaded.utilization}`);
  assert.ok(overloaded.recommendedMinFetchingIntervalMs >= 35000);

  // At 45000ms with 2300ms RTT + 300ms delay = 2600ms -> 26s/45s = 0.578 <= 0.70 target
  const healthySlaves = slaves.map((s) => makeRt(s.deviceId, s.slaveAddress, 45000, 2300, 'online'));
  const healthy = computeGatewayCapacity(healthySlaves, { interRequestDelayMs: 300, targetUtilization: 0.7 });
  assert.equal(healthy.overloaded, false);
  assert.ok(healthy.utilization <= 0.7, `Expected utilization <= 0.7, got ${healthy.utilization}`);
});

test('Phase D: bounded adaptive timing spaces slow device without mutating user fetchingIntervalMs', () => {
  const rt = makeRt('slow-1', 5, 2000, null, 'online');
  for (let i = 0; i < 25; i++) {
    recordDeviceRttSample(rt, 2200 + (i % 3) * 100);
  }
  assert.equal(rt.rttSamplesMs.length, 20, 'RTT sample window must remain bounded to 20');
  assert.ok(rt.p95RttMs >= 2300);

  const now = 100000;
  computeNextDueTimeMs(rt, now, 250, 300000);
  assert.equal(rt.fetchingIntervalMs, 2000, 'User-configured fetchingIntervalMs must never be overwritten');
  assert.ok(rt.effectiveIntervalMs >= 3400, `Expected adaptive spacing >= 3400ms, got ${rt.effectiveIntervalMs}`);
});

test('Phase D: offline recovery uses bounded backoff and caps at maxOfflineRecoveryIntervalMs', () => {
  const rt = makeRt('off-1', 1, 5000, null, 'offline');
  rt.currentRecoveryIntervalMs = 600000; // exceeds 120000 default cap
  const due = computeNextDueTimeMs(rt, 1000, 200, 300000);
  assert.equal(rt.effectiveIntervalMs, rt.effectiveTiming.maxOfflineRecoveryIntervalMs);
  assert.equal(due, 1000 + rt.effectiveTiming.maxOfflineRecoveryIntervalMs);
});
