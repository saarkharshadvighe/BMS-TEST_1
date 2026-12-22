'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';

const { SensorValidationEngine } = require('../dist/communication/sensor-validator');
const { DeviceStateStore } = require('../dist/communication/device-state.store');
const {
  getIstMinuteBucket,
  getIstDayStartUtc,
  formatIstTime12h,
  formatIstDateTime12h,
} = require('../dist/common/utils/ist-time');
const { APP_ENTITIES } = require('../dist/database/data-source');
const { AddTankHistoryAndValidationTables1700000000007 } = require('../dist/database/migrations/1700000000007-AddTankHistoryAndValidationTables');
const { AddLearningProfilesAndMinuteBucket1700000000008 } = require('../dist/database/migrations/1700000000008-AddLearningProfilesAndMinuteBucket');
const { TankHistory } = require('../dist/devices/entities/tank-history.entity');
const { SensorAnomalyEvent } = require('../dist/devices/entities/sensor-anomaly-event.entity');
const { SensorLearningProfile } = require('../dist/devices/entities/sensor-learning-profile.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { TankHistoryService } = require('../dist/devices/tank-history.service');

test('Cases 1-19: Auto-learning (30m), insufficient data, spike rejection, >60m offline recovery, and Fetch toggle', () => {
  const engine = new SensorValidationEngine();
  const id1 = { gatewayId: 'GW1', deviceId: 'dev1', sensorSlot: 1, tankId: 'tank1' };
  const id2 = { gatewayId: 'GW1', deviceId: 'dev1', sensorSlot: 3, tankId: 'tank3' };
  const prof = {
    capacityLiters: 10000,
    maxFillRateLpm: 500,
    maxDrainRateLpm: 500,
    initSamplesRequired: 1,
    learningDurationMs: 1800000,
    minQualifiedSamples: 15,
    offlineRelearnThresholdMs: 3600000,
  };

  // Case 1 & 2: Fetch ON starts INITIAL_LEARNING independently
  const t0 = Date.UTC(2026, 11, 22, 4, 30, 0);
  engine.onAutoPollingStateChanged(id1, true, t0, 1000);
  engine.onAutoPollingStateChanged(id2, true, t0, 1000);
  assert.equal(engine.getLearningSnapshot(id1, t0, 1000).learningState, 'INITIAL_LEARNING');
  assert.equal(engine.getLearningSnapshot(id2, t0, 1000).learningState, 'INITIAL_LEARNING');

  // Case 4: 30m elapsed with only 5 samples -> LEARNING_INSUFFICIENT_DATA
  let seq = 0;
  for (let i = 0; i < 5; i++) {
    const ts = t0 + i * 450000;
    const mono = 1000 + i * 450000;
    engine.evaluate(id2, {
      timestampMs: ts, monoMs: mono, observationSeq: ++seq, enableMask: 5,
      value1: 150, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 150, waterLevelPct: 50, crcValid: true,
    }, prof);
  }
  assert.equal(engine.getTracker(id2).learningState, 'LEARNING_INSUFFICIENT_DATA');

  // Case 3 & 5-12: Sensor 1 gets 16 qualified samples over 30m + rejected spikes (98%, 0%, bad CRC)
  for (let i = 0; i < 16; i++) {
    const ts = t0 + i * 120000;
    const mono = 1000 + i * 120000;
    engine.evaluate(id1, {
      timestampMs: ts, monoMs: mono, observationSeq: ++seq, enableMask: 5,
      value1: 150, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 150, waterLevelPct: 50, crcValid: true,
    }, prof);
    // Inject fake 98% and 0% and CRC invalid -> must be rejected and NOT poison baseline
    const r98 = engine.evaluate(id1, {
      timestampMs: ts + 10000, monoMs: mono + 10000, observationSeq: ++seq, enableMask: 5,
      value1: 24, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 294, waterLevelPct: 98, crcValid: true,
    }, prof);
    assert.equal(r98.accepted, false);
    const rCrc = engine.evaluate(id1, {
      timestampMs: ts + 20000, monoMs: mono + 20000, observationSeq: ++seq, enableMask: 5,
      value1: 0, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 0, waterLevelPct: 0, crcValid: false,
    }, prof);
    assert.equal(rCrc.accepted, false);
  }
  assert.equal(engine.getTracker(id1).learningState, 'LEARNED');
  assert.equal(engine.getTracker(id1).lastKnownGood.waterLevelPct, 50);

  // Case 19: Fetch OFF and ON does NOT reset LEARNED profile
  engine.onAutoPollingStateChanged(id1, false, t0 + 2000000, 2001000);
  engine.onAutoPollingStateChanged(id1, true, t0 + 2010000, 2011000);
  assert.equal(engine.getTracker(id1).learningState, 'LEARNED');

  // Case 13: Offline < 60m preserves LEARNED
  engine.recordCommunicationFailure(id1, t0 + 2100000, 2101000);
  engine.recordCommunicationFailure(id1, t0 + 4000000, 4001000); // 1900s < 3600s
  assert.equal(engine.getTracker(id1).relearningRequired, false);

  // Case 14, 15, 16: Offline > 60m -> relearningRequired -> RECOVERY_LEARNING on return
  engine.recordCommunicationFailure(id1, t0 + 5800000, 5801000); // 3700s > 3600s
  assert.equal(engine.getTracker(id1).relearningRequired, true);
  assert.equal(engine.getTracker(id1).learningState, 'RELEARNING_REQUIRED');

  const ret = engine.evaluate(id1, {
    timestampMs: t0 + 5900000, monoMs: 5901000, observationSeq: ++seq, enableMask: 5,
    value1: 180, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 180, waterLevelPct: 60, crcValid: true,
  }, prof);
  assert.equal(ret.learningState, 'RECOVERY_LEARNING');
  assert.equal(ret.accepted, true, 'Plausible level after >60m offline should be accepted');
});

test('Cases 20-27: 1-minute IST history bucket, 2-calendar-day IST retention, and profile survival', async () => {
  const tmpDb = path.join(os.tmpdir(), `ipvde_ret_${Date.now()}.sqlite`);
  const ds = new DataSource({ type: 'sqlite', database: tmpDb, entities: APP_ENTITIES, synchronize: true });
  await ds.initialize();
  await ds.query('PRAGMA foreign_keys = OFF');
  await new AddTankHistoryAndValidationTables1700000000007().up(ds.createQueryRunner());
  await new AddLearningProfilesAndMinuteBucket1700000000008().up(ds.createQueryRunner());

  const histRepo = ds.getRepository(TankHistory);
  const anomRepo = ds.getRepository(SensorAnomalyEvent);
  const profRepo = ds.getRepository(SensorLearningProfile);
  const devRepo = ds.getRepository(Device);

  const stateStore = new DeviceStateStore(10);
  const mockComm = { stateStore };
  const svc = new TankHistoryService(histRepo, anomRepo, profRepo, devRepo, mockComm);

  // Save a learning profile to verify it survives history retention cleanup
  await profRepo.save(profRepo.create({
    gatewayId: 'GW1', deviceId: 'd1', sensorSlot: 1, tankId: 't1',
    learningState: 'LEARNED', relearningRequired: false, profileVersion: 2,
    updatedAtUtc: new Date(),
  }));

  // Dec 23 2026 00:05:00 IST = Dec 22 2026 18:35:00 UTC
  const nowUtc = new Date(Date.UTC(2026, 11, 22, 18, 35, 0));
  const dec21Utc = new Date(Date.UTC(2026, 11, 21, 10, 0, 0)); // Dec 21 15:30 IST (should be deleted)
  const dec22Utc = new Date(Date.UTC(2026, 11, 22, 10, 0, 0)); // Dec 22 15:30 IST (Yesterday -> retained)
  const dec23Utc = new Date(Date.UTC(2026, 11, 22, 18, 32, 0)); // Dec 23 00:02 IST (Today -> retained)

  // Case 20: Two observations in same IST minute -> upsert keeps 1 row with latest seq
  svc.enqueueValidationEvent('d1', 't1', 1, {
    accepted: true, quality: 'VALID', learningState: 'LEARNED', connectivity: 'ONLINE',
    reasons: [], anomalyType: null, physicalCoverage: 'complete', needsConfirmationRead: false,
    profileVersion: 1,
    latestCandidate: { timestampMs: dec22Utc.getTime(), observationSeq: 1, enableMask: 1, value1: 100, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 100, waterLevelPct: 40 },
    lastKnownGood: { value1: 100, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 100, waterLevelPct: 40, acceptedAtMs: dec22Utc.getTime(), observationSeq: 1 },
  });
  svc.enqueueValidationEvent('d1', 't1', 1, {
    accepted: true, quality: 'VALID', learningState: 'LEARNED', connectivity: 'ONLINE',
    reasons: [], anomalyType: null, physicalCoverage: 'complete', needsConfirmationRead: false,
    profileVersion: 1,
    latestCandidate: { timestampMs: dec22Utc.getTime() + 15000, observationSeq: 2, enableMask: 1, value1: 102, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 102, waterLevelPct: 42 },
    lastKnownGood: { value1: 102, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 102, waterLevelPct: 42, acceptedAtMs: dec22Utc.getTime() + 15000, observationSeq: 2 },
  });
  // Insert Dec 21 (old) and Dec 23 (today)
  svc.enqueueValidationEvent('d1', 't1', 1, {
    accepted: true, quality: 'VALID', learningState: 'LEARNED', connectivity: 'ONLINE',
    reasons: [], anomalyType: null, physicalCoverage: 'complete', needsConfirmationRead: false,
    profileVersion: 1,
    latestCandidate: { timestampMs: dec21Utc.getTime(), observationSeq: 0, enableMask: 1, value1: 90, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 90, waterLevelPct: 30 },
    lastKnownGood: { value1: 90, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 90, waterLevelPct: 30, acceptedAtMs: dec21Utc.getTime(), observationSeq: 0 },
  });
  svc.enqueueValidationEvent('d1', 't1', 1, {
    accepted: true, quality: 'VALID', learningState: 'LEARNED', connectivity: 'ONLINE',
    reasons: [], anomalyType: null, physicalCoverage: 'complete', needsConfirmationRead: false,
    profileVersion: 1,
    latestCandidate: { timestampMs: dec23Utc.getTime(), observationSeq: 3, enableMask: 1, value1: 110, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 110, waterLevelPct: 45 },
    lastKnownGood: { value1: 110, fault: 0, connect: 1, distanceCm: 0, waterLevelCm: 110, waterLevelPct: 45, acceptedAtMs: dec23Utc.getTime(), observationSeq: 3 },
  });
  await svc.flushBatches();

  let allRows = await histRepo.find({ order: { observedAtUtc: 'ASC' } });
  assert.equal(allRows.length, 3, 'Must have 1 row per IST minute bucket (Dec 21, Dec 22, Dec 23)');
  assert.equal(allRows[1].waterLevelPct, 42, 'Same-minute upsert must keep latest observation (42%)');

  // Case 23-27: Run 2-calendar-day retention cleanup at Dec 23 00:05 IST -> deletes Dec 21, keeps Dec 22 & 23
  const cleanRes = await svc.cleanupTwoDayRetention(nowUtc);
  assert.equal(cleanRes.deleted, 1, 'Only Dec 21 row should be deleted');
  allRows = await histRepo.find({ order: { observedAtUtc: 'ASC' } });
  assert.equal(allRows.length, 2);
  assert.equal(allRows[0].waterLevelPct, 42);
  assert.equal(allRows[1].waterLevelPct, 45);

  const profAfter = await profRepo.find();
  assert.equal(profAfter.length, 1, 'Learning profile must survive history cleanup');

  await ds.destroy();
  try { fs.unlinkSync(tmpDb); } catch {}
});

test('Cases 28-29: IST 12-hour AM/PM formatting (midnight 12:00 AM, noon 12:00 PM) and IST date boundaries', () => {
  // 2026-12-22 00:00:00 IST = 2026-12-21 18:30:00 UTC
  const midnightIstUtc = Date.UTC(2026, 11, 21, 18, 30, 0);
  assert.equal(formatIstTime12h(midnightIstUtc), '12:00:00 AM');
  assert.equal(formatIstDateTime12h(midnightIstUtc), '22 Dec 2026, 12:00:00 AM');

  // 2026-12-22 12:00:00 IST = 2026-12-22 06:30:00 UTC
  const noonIstUtc = Date.UTC(2026, 11, 22, 6, 30, 0);
  assert.equal(formatIstTime12h(noonIstUtc), '12:00:00 PM');
  assert.equal(formatIstDateTime12h(noonIstUtc), '22 Dec 2026, 12:00:00 PM');

  // 2026-12-22 15:45:20 IST = 2026-12-22 10:15:20 UTC
  const afternoonUtc = Date.UTC(2026, 11, 22, 10, 15, 20);
  assert.equal(formatIstDateTime12h(afternoonUtc), '22 Dec 2026, 03:45:20 PM');
  assert.equal(getIstMinuteBucket(afternoonUtc), '2026-12-22 15:45');
  assert.equal(getIstDayStartUtc(afternoonUtc, 0).toISOString(), '2026-12-21T18:30:00.000Z');
  assert.equal(getIstDayStartUtc(afternoonUtc, 1).toISOString(), '2026-12-20T18:30:00.000Z');
});
