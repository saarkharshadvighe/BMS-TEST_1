require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.STEADY_STATE_FLUSH_MS = '500';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DeviceStateStore } = require('../dist/communication/device-state.store');

test('Phase E (RC-03): throttled steady-state persistence flushes unchanged polls after interval without per-poll DB spam', async () => {
  const store = new DeviceStateStore();
  let persistCount = 0;
  store.setPersister(async () => {
    persistCount += 1;
    return true;
  });

  const dev = {
    id: 'dev-steady',
    topicDeviceId: 'SE-2026120105',
    macAddress: 'SE-2026120105',
    slaveAddress: '5',
    configGeneration: 1,
    persistenceRevision: 1,
    holdingRegisters: {},
    connectionStatus: 'Connected',
    isEnabled: true,
  };
  store.initializeDeviceState(dev, 1);

  // Poll 1: unchanged value 0, status already 'Connected', but lastPersistedAtMs === null -> schedules flush
  store.applyReadResponse({
    deviceId: 'dev-steady',
    startAddr: 150,
    values: [0, 0],
    configGeneration: 1,
    observationSeq: store.nextObservationSeq(),
    nowMs: 1000,
  });
  await store.flushDeviceState('dev-steady');
  assert.equal(persistCount, 1);

  // Poll 2 at 1200ms (< 500ms window), unchanged values -> skipped
  store.applyReadResponse({
    deviceId: 'dev-steady',
    startAddr: 150,
    values: [0, 0],
    configGeneration: 1,
    observationSeq: store.nextObservationSeq(),
    nowMs: 1200,
  });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(persistCount, 1, 'Steady-state unchanged poll within throttle window must skip SQLite write');

  // Poll 3 after throttle window (>= 500ms after Date.now() lastPersistedAtMs) -> flushes cleanly
  store.applyReadResponse({
    deviceId: 'dev-steady',
    startAddr: 150,
    values: [0, 0],
    configGeneration: 1,
    observationSeq: store.nextObservationSeq(),
    nowMs: Date.now() + 100000,
  });
  await store.flushDeviceState('dev-steady');
  assert.equal(persistCount, 2, 'Steady-state poll after throttle window must persist freshness');
  store.clearTimers();
});

test('Phase E: genuine zero values stay observed and persisted DB values stay marked persisted (not newly observed) on restart', () => {
  const store1 = new DeviceStateStore();
  const dev = {
    id: 'dev-zero',
    topicDeviceId: 'GW1',
    macAddress: 'GW1',
    slaveAddress: '1',
    configGeneration: 1,
    persistenceRevision: 1,
    holdingRegisters: Object.assign(Array(151).fill(null), { 150: 0 }),
    connectionStatus: 'Not Connected',
    isEnabled: true,
  };
  store1.initializeDeviceState(dev, 1);
  const snap = store1.getDeviceSnapshot('dev-zero');
  assert.equal(snap.registers[150], 0);
  assert.equal(snap.validity[150], 'persisted', 'Restart hydration must mark DB values persisted, not newly observed');
  assert.equal(snap.validity[151], 'unknown', 'Never-observed register must remain unknown');
  store1.clearTimers();
});
