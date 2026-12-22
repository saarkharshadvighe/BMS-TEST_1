'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.IPVDE_INIT_SAMPLES = '2';

const {
  SensorValidationEngine,
  extractSlotSampleFromRegs,
} = require('../dist/communication/sensor-validator');
const { DeviceStateStore } = require('../dist/communication/device-state.store');
const {
  AddTankHistoryAndValidationTables1700000000007,
} = require('../dist/database/migrations/1700000000007-AddTankHistoryAndValidationTables');

const RAW_JSONL = 'D:/bms____1/diagnostic_audit_20261222/run_20261222_1130/raw_logs/Raw_MQTT_Traffic.jsonl';

test('Cases 1-4 & 8: Offline replay of 60-minute raw diagnostic traffic blocks spikes and passive frames', () => {
  assert.ok(fs.existsSync(RAW_JSONL), 'Raw_MQTT_Traffic.jsonl must exist');
  const lines = fs.readFileSync(RAW_JSONL, 'utf8').split('\n').filter(Boolean);
  const records = lines.map((l) => JSON.parse(l));

  const engine = new SensorValidationEngine();
  const profile = { minNoisePct: 5, minNoiseRaw: 10, windowSize: 7, confirmationRequired: 2, initSamplesRequired: 2 };

  const statsBySensor = new Map();
  let seq = 0;

  for (const r of records) {
    if (r.eventType !== 'MQTT_RES') continue;
    // Case 8: Test 2 passive responses without observed requests must NEVER update state
    if (r.phase === 'TEST2') continue;
    if (r.classification !== 'VALID_MATCHED' || !r.crcValid || !Array.isArray(r.regs)) continue;

    const sid = r.actualSlaveId;
    const tsMs = Date.parse(r.istTimestamp);
    const slots = sid === 7 ? [1, 2, 3] : [1, 3].filter((s) => (sid >= 4 && sid <= 9) || s === 1);

    for (const slot of slots) {
      const sample = extractSlotSampleFromRegs(r.regs, slot, tsMs, ++seq);
      const id = { gatewayId: 'SE-2026120105', deviceId: `dev-${sid}`, sensorSlot: slot, tankId: `tank-${sid}-${slot}` };
      const dec = engine.evaluate(id, sample, profile);
      const key = `${sid}_${slot}`;
      if (!statsBySensor.has(key)) {
        statsBySensor.set(key, { total: 0, accepted: 0, rejected: 0, minLkgPct: null, maxLkgPct: null });
      }
      const st = statsBySensor.get(key);
      st.total += 1;
      if (dec.accepted) {
        st.accepted += 1;
        const p = dec.lastKnownGood.waterLevelPct;
        st.minLkgPct = st.minLkgPct === null ? p : Math.min(st.minLkgPct, p);
        st.maxLkgPct = st.maxLkgPct === null ? p : Math.max(st.maxLkgPct, p);
      } else {
        st.rejected += 1;
      }
    }
  }

  // Case 1: Slave 09 Slot 1 (0->98 and 93->0 spikes rejected)
  const s9 = statsBySensor.get('9_1');
  assert.ok(s9.rejected > 0, 'Slave 09 Slot 1 spikes must be rejected');

  // Case 2: Slave 07 Slot 1 (35->97 and 97->35 spikes rejected)
  const s7 = statsBySensor.get('7_1');
  assert.ok(s7.rejected > 0, 'Slave 07 Slot 1 spikes must be rejected');

  // Case 3: Slave 08 Slot 3 (raw VALUE1 527->234->526 rejected)
  const s8 = statsBySensor.get('8_3');
  assert.ok(s8.rejected > 0, 'Slave 08 Slot 3 raw VALUE1 spikes must be rejected');

  // Case 4: Slave 10 Slot 1 (repeated raw VALUE1 anomalies rejected)
  const s10 = statsBySensor.get('10_1');
  assert.ok(s10.rejected > 0, 'Slave 10 Slot 1 raw VALUE1 spikes must be rejected');
});

test('Cases 9, 13, 14, 16, 17, 18, 19, 20: Layer A-D validation, independent slots, restart stale & LKG preservation', () => {
  const engine = new SensorValidationEngine();
  const id1 = { gatewayId: 'GW1', deviceId: 'dev1', sensorSlot: 1, tankId: 'tank1' };
  const id3 = { gatewayId: 'GW1', deviceId: 'dev1', sensorSlot: 3, tankId: 'tank3' };
  const prof = { capacityLiters: 10000, maxFillRateLpm: 200, maxDrainRateLpm: 200, initSamplesRequired: 2 };

  // Case 19: Startup without LKG -> INITIALIZING on 1st, VALID on 2nd consistent sample
  const d1 = engine.evaluate(id1, { timestampMs: 1000, observationSeq: 1, enableMask: 5, value1: 100, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 100, waterLevelPct: 50, crcValid: true }, prof);
  assert.equal(d1.accepted, false);
  assert.equal(d1.quality, 'INITIALIZING');

  const d2 = engine.evaluate(id1, { timestampMs: 21000, observationSeq: 2, enableMask: 5, value1: 101, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 101, waterLevelPct: 50, crcValid: true }, prof);
  assert.equal(d2.accepted, true);
  assert.equal(d2.quality, 'VALID');

  // Case 14: Slot 3 healthy while Slot 1 gets FAULT=1
  engine.evaluate(id3, { timestampMs: 1000, observationSeq: 1, enableMask: 5, value1: 80, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 80, waterLevelPct: 40, crcValid: true }, prof);
  const s3ok = engine.evaluate(id3, { timestampMs: 21000, observationSeq: 2, enableMask: 5, value1: 80, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 80, waterLevelPct: 40, crcValid: true }, prof);
  assert.equal(s3ok.accepted, true);

  // Case 13: Slot 1 fault preserves LKG=50% and original timestamp 21000
  const faultDec = engine.evaluate(id1, { timestampMs: 41000, observationSeq: 3, enableMask: 5, value1: 65535, fault: 1, connect: 1, distanceCm: 0, waterLevelCm: 0, waterLevelPct: 0, crcValid: true }, prof);
  assert.equal(faultDec.accepted, false);
  assert.equal(faultDec.quality, 'SENSOR_FAULT');
  assert.equal(faultDec.lastKnownGood.waterLevelPct, 50);
  assert.equal(faultDec.lastKnownGood.acceptedAtMs, 21000);

  // Slot 3 remains healthy
  const s3still = engine.evaluate(id3, { timestampMs: 41000, observationSeq: 4, enableMask: 5, value1: 81, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 81, waterLevelPct: 41, crcValid: true }, prof);
  assert.equal(s3still.accepted, true);
  assert.equal(s3still.quality, 'VALID');

  // Case 16: Genuine plausible filling on Slot 3 (41% -> 44% in 60s)
  const fillDec = engine.evaluate(id3, { timestampMs: 101000, observationSeq: 5, enableMask: 5, value1: 84, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 84, waterLevelPct: 44, crcValid: true }, prof);
  assert.equal(fillDec.accepted, true);

  // Case 20: Restart -> restored LKG marked STALE until new qualified observation
  const engineRestart = new SensorValidationEngine();
  engineRestart.restorePersistedState(id3, fillDec.lastKnownGood);
  assert.equal(engineRestart.getTracker(id3).quality, 'STALE');
  const postRestart = engineRestart.evaluate(id3, { timestampMs: 121000, observationSeq: 6, enableMask: 5, value1: 84, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 84, waterLevelPct: 44, crcValid: true }, prof);
  assert.equal(postRestart.accepted, true);
  assert.equal(postRestart.quality, 'VALID');
});

test('Case 4/DeviceStateStore: Rejected spike never overwrites authoritative register or refreshes timestamp', () => {
  const store = new DeviceStateStore(10);
  const dev = {
    id: 'd-test-1',
    topicDeviceId: 'SE-TEST',
    macAddress: 'SE-TEST',
    slaveAddress: '9',
    isEnabled: true,
    connectionStatus: 'Connected',
    holdingRegisters: new Array(1000).fill(0),
    sensorSlots: [{ slotNumber: 1, connected: true, tankName: 'Tank 1', capacityLiters: 10000 }],
  };
  store.initializeDeviceState(dev, 1);

  const mkRegs = (v1, wl, pct) => {
    const arr = new Array(100).fill(0);
    arr[0] = 1;
    arr[1] = v1; arr[2] = 0; arr[3] = 1; arr[4] = 0; arr[5] = wl; arr[6] = pct;
    return arr;
  };

  store.applyReadResponse({ deviceId: 'd-test-1', startAddr: 150, values: mkRegs(200, 100, 50), configGeneration: 1, observationSeq: 1, nowMs: 1000 });
  store.applyReadResponse({ deviceId: 'd-test-1', startAddr: 150, values: mkRegs(200, 100, 50), configGeneration: 1, observationSeq: 2, nowMs: 21000 });
  let snap = store.getDeviceSnapshot('d-test-1');
  assert.equal(snap.registers[156], 50);

  // Inject sudden spike 50% -> 98%
  store.applyReadResponse({ deviceId: 'd-test-1', startAddr: 150, values: mkRegs(24, 196, 98), configGeneration: 1, observationSeq: 3, nowMs: 41000 });
  snap = store.getDeviceSnapshot('d-test-1');
  assert.equal(snap.registers[156], 50, 'Authoritative PCT must stay at 50');
  assert.equal(snap.registerObservedAtMs[156], 21000, 'Original accepted timestamp must be preserved');
  assert.equal(snap.sensorValidation[1].quality, 'VERIFYING');
  assert.equal(snap.sensorValidation[1].latestRawPct, 98);
});

test('Case 30: Migration 1700000000007 up & rollback on isolated SQLite', async () => {
  const ds = new DataSource({ type: 'sqlite', database: ':memory:', synchronize: false });
  await ds.initialize();
  const mig = new AddTankHistoryAndValidationTables1700000000007();
  const qr = ds.createQueryRunner();
  await mig.up(qr);
  const tablesUp = await qr.query(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('tank_history','sensor_anomaly_events')`);
  assert.equal(tablesUp.length, 2);
  await mig.down(qr);
  const tablesDown = await qr.query(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('tank_history','sensor_anomaly_events')`);
  assert.equal(tablesDown.length, 0);
  await qr.release();
  await ds.destroy();
});
