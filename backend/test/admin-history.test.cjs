require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const { Test } = require('@nestjs/testing');

const { AdminHistoryController } = require('../dist/devices/admin-history.controller');
const { TankHistoryService } = require('../dist/devices/tank-history.service');
const { TankHistory } = require('../dist/devices/entities/tank-history.entity');
const { AdminRegisterHistory } = require('../dist/devices/entities/admin-register-history.entity');
const { SensorAnomalyEvent } = require('../dist/devices/entities/sensor-anomaly-event.entity');
const { SensorLearningProfile } = require('../dist/devices/entities/sensor-learning-profile.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const {
  AddAdminRegisterHistory1700000000011,
} = require('../dist/database/migrations/1700000000011-AddAdminRegisterHistory');

test('Admin Register History: valid+invalid recording, filtering, sorting, selected & range delete', async (t) => {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [
      TankHistory,
      AdminRegisterHistory,
      SensorAnomalyEvent,
      SensorLearningProfile,
      Device,
      Tower,
      Society,
      Organisation,
      Distributor,
    ],
  });
  await ds.initialize();
  t.after(async () => ds.destroy());

  const dist = await ds.getRepository(Distributor).save(
    ds.getRepository(Distributor).create({ name: 'Dist', ownerName: 'Owner', isEnabled: true }),
  );
  const org = await ds.getRepository(Organisation).save(
    ds.getRepository(Organisation).create({ distributorId: dist.id, name: 'Org', isEnabled: true }),
  );
  const soc = await ds.getRepository(Society).save(
    ds.getRepository(Society).create({
      distributorId: dist.id,
      organisationId: org.id,
      name: 'Soc',
      societyCode: 'S1',
      isEnabled: true,
    }),
  );
  const tower = await ds.getRepository(Tower).save(
    ds.getRepository(Tower).create({ societyId: soc.id, name: 'Tower A', isEnabled: true }),
  );
  const dev1 = await ds.getRepository(Device).save(
    ds.getRepository(Device).create({
      towerId: tower.id,
      name: 'Slave 01',
      slaveAddress: '01',
      macAddress: 'SE-01',
      fetchingInterval: 10000,
      dataAddress: 150,
      registerCount: 100,
      isEnabled: true,
    }),
  );

  const commStub = {
    stateStore: {
      onSensorValidation: () => () => {},
      getDeviceSnapshot: () => null,
    },
  };
  const auditLogs = [];
  const auditStub = {
    log: async (entry) => {
      auditLogs.push(entry);
    },
  };

  const service = new TankHistoryService(
    ds.getRepository(TankHistory),
    ds.getRepository(SensorAnomalyEvent),
    ds.getRepository(SensorLearningProfile),
    ds.getRepository(Device),
    commStub,
    ds.getRepository(AdminRegisterHistory),
    auditStub,
  );

  const module = await Test.createTestingModule({
    controllers: [AdminHistoryController],
    providers: [{ provide: TankHistoryService, useValue: service }],
  }).compile();

  const controller = module.get(AdminHistoryController);

  const t1 = Date.parse('2026-12-27T04:00:00.000Z');
  const t2 = Date.parse('2026-12-27T05:00:00.000Z');

  // Enqueue 1 VALID and 1 INVALID observation
  service.enqueueValidationEvent(dev1.id, `${dev1.id}::slot1`, 1, {
    accepted: true,
    quality: 'VALID',
    profileVersion: 1,
    reasons: [],
    latestCandidate: {
      value1: 140,
      fault: 0,
      connect: 1,
      distanceCm: 10,
      waterLevelCm: 140,
      waterLevelPct: 70,
      timestampMs: t1,
      observationSeq: 1,
    },
    lastKnownGood: {
      value1: 140,
      waterLevelCm: 140,
      waterLevelPct: 70,
      acceptedAtMs: t1,
      observationSeq: 1,
    },
  });

  service.enqueueValidationEvent(dev1.id, `${dev1.id}::slot1`, 1, {
    accepted: false,
    quality: 'SPIKE_REJECTED',
    anomalyType: 'SPIKE',
    profileVersion: 1,
    reasons: ['Sudden spike +90%'],
    latestCandidate: {
      value1: 250,
      fault: 0,
      connect: 1,
      distanceCm: 0,
      waterLevelCm: 250,
      waterLevelPct: 99,
      timestampMs: t2,
      observationSeq: 2,
    },
    lastKnownGood: {
      value1: 140,
      waterLevelCm: 140,
      waterLevelPct: 70,
      acceptedAtMs: t1,
      observationSeq: 1,
    },
  });

  await service.flushBatches();

  // User-facing tank_history must ONLY contain the 1 VALID row
  assert.equal(await ds.getRepository(TankHistory).count(), 1);

  // Admin History must contain BOTH valid and invalid rows
  const allRes = await controller.list(dev1.id, '1', 'all', undefined, undefined, undefined, 'observedAtUtc', 'ASC', '1', '50');
  assert.equal(allRes.total, 2);
  assert.equal(allRes.items[0].isValid, true);
  assert.equal(allRes.items[0].registers.value1Addr, 151);
  assert.equal(allRes.items[1].isValid, false);
  assert.equal(allRes.items[1].quality, 'SPIKE_REJECTED');

  const invalidOnly = await controller.list(dev1.id, undefined, 'invalid');
  assert.equal(invalidOnly.total, 1);

  // Preview + Delete by range (only invalid row in t2 window)
  const adminUser = { userId: 'u-admin', username: 'superadmin' };
  const preview = await controller.deletePreview('2026-12-27T04:30:00.000Z', '2026-12-27T05:30:00.000Z', dev1.id, '1', 'all');
  assert.equal(preview.count, 1);

  const delRange = await controller.deleteByRange(adminUser, {
    from: '2026-12-27T04:30:00.000Z',
    to: '2026-12-27T05:30:00.000Z',
    deviceId: dev1.id,
    sensorSlot: 1,
    validity: 'all',
  });
  assert.equal(delRange.deleted, 1);
  assert.equal((await controller.list()).total, 1);

  // Delete selected remaining row
  const remainingId = (await controller.list()).items[0].id;
  const delSel = await controller.deleteSelected(adminUser, { ids: [remainingId] });
  assert.equal(delSel.deleted, 1);
  assert.equal((await controller.list()).total, 0);
  assert.equal(auditLogs.length, 2);
});

test('Migration 1700000000011 up (with backfill) and down on isolated SQLite', async (t) => {
  const ds = new DataSource({ type: 'sqlite', database: ':memory:' });
  await ds.initialize();
  t.after(async () => ds.destroy());

  await ds.query(`
    CREATE TABLE tank_history (
      id varchar PRIMARY KEY, tank_id varchar, device_id varchar, sensor_slot integer,
      observed_at_utc datetime, minute_bucket varchar, water_level_pct integer,
      water_level_cm integer, estimated_liters integer, value1 integer, quality varchar,
      observation_seq integer, profile_version varchar
    )
  `);
  await ds.query(`
    CREATE TABLE sensor_anomaly_events (
      id varchar PRIMARY KEY, tank_id varchar, device_id varchar, sensor_slot integer,
      detected_at_utc datetime, anomaly_type varchar, severity varchar, raw_value1 integer,
      raw_pct integer, accepted_pct integer, reason text, observation_seq integer
    )
  `);
  await ds.query(
    `INSERT INTO tank_history VALUES ('th1','t1','d1',1,'2026-12-26T10:00:00Z','2026-12-26 15:30',55,110,NULL,110,'VALID',1,'v1')`,
  );
  await ds.query(
    `INSERT INTO sensor_anomaly_events VALUES ('sa1','t1','d1',1,'2026-12-26T10:05:00Z','SPIKE','SUSPECTED',220,99,55,'Spike',2)`,
  );

  const qr = ds.createQueryRunner();
  const mig = new AddAdminRegisterHistory1700000000011();
  await mig.up(qr);

  const rows = await ds.query(`SELECT id, is_valid, quality FROM admin_register_history ORDER BY is_valid DESC`);
  assert.equal(rows.length, 2);
  assert.equal(Number(rows[0].is_valid), 1);
  assert.equal(Number(rows[1].is_valid), 0);

  await mig.down(qr);
  const tbl = await ds.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='admin_register_history'`);
  assert.equal(tbl.length, 0);
});
