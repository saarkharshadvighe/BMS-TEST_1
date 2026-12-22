'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';

const { APP_ENTITIES } = require('../dist/database/data-source');
const { AddTankHistoryAndValidationTables1700000000007 } = require('../dist/database/migrations/1700000000007-AddTankHistoryAndValidationTables');
const { AddLearningProfilesAndMinuteBucket1700000000008 } = require('../dist/database/migrations/1700000000008-AddLearningProfilesAndMinuteBucket');
const { Device } = require('../dist/devices/entities/device.entity');
const { TankHistory } = require('../dist/devices/entities/tank-history.entity');
const { SensorAnomalyEvent } = require('../dist/devices/entities/sensor-anomaly-event.entity');
const { SensorLearningProfile } = require('../dist/devices/entities/sensor-learning-profile.entity');
const { AuditLog } = require('../dist/audit-logs/entities/audit-log.entity');
const { DevicesService } = require('../dist/devices/devices.service');
const { TankHistoryService } = require('../dist/devices/tank-history.service');
const { DeviceStateStore } = require('../dist/communication/device-state.store');

test('Isolated E2E: Admin tank rename (Overhead/Underground), history preservation, restart persistence, and unauthorized rejection', async () => {
  const tmpDb = path.join(os.tmpdir(), `ipvde_e2e_${Date.now()}.sqlite`);
  const ds1 = new DataSource({ type: 'sqlite', database: tmpDb, entities: APP_ENTITIES, synchronize: true });
  await ds1.initialize();
  await ds1.query('PRAGMA foreign_keys = OFF');
  await new AddTankHistoryAndValidationTables1700000000007().up(ds1.createQueryRunner());
  await new AddLearningProfilesAndMinuteBucket1700000000008().up(ds1.createQueryRunner());

  const devRepo = ds1.getRepository(Device);
  const histRepo = ds1.getRepository(TankHistory);
  const anomRepo = ds1.getRepository(SensorAnomalyEvent);
  const profRepo = ds1.getRepository(SensorLearningProfile);
  const auditRepo = ds1.getRepository(AuditLog);

  const dev = await devRepo.save(devRepo.create({
    towerId: 'tower-test-1',
    name: 'D',
    deviceType: 'Modbus Controller',
    macAddress: 'SE-TEST',
    slaveAddress: '04',
    topicDeviceId: 'SE-TEST',
    dataAddress: '150',
    registerCount: 100,
    fetchingInterval: 20000,
    sensorSlots: [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: 10000 },
      { slotNumber: 3, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 3', capacityLiters: 15000 },
    ],
  }));

  const stateStore = new DeviceStateStore(10);
  stateStore.initializeDeviceState(dev, 1);
  let modbusWrites = 0;
  const mockComm = {
    stateStore,
    onDeviceUpserted: (d) => stateStore.configureDeviceSensors(d),
    writeRegister: async () => { modbusWrites += 1; },
  };
  const mockAudit = {
    log: async (entry) => auditRepo.save(auditRepo.create(entry)),
  };
  const dummyRepo = { findOne: async () => ({ id: 'scope-1', societyId: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1' }), find: async () => [] };
  const devicesSvc = new DevicesService(devRepo, dummyRepo, dummyRepo, dummyRepo, dummyRepo, dummyRepo, mockAudit, mockComm);
  const histSvc = new TankHistoryService(histRepo, anomRepo, profRepo, devRepo, mockComm);
  await histSvc.onModuleInit();

  // Seed 2 validated observations on Slot 1 and Slot 3
  const mkRegs = (p1, p3) => {
    const a = new Array(100).fill(0);
    a[0] = 5;
    a[1] = 100; a[3] = 1; a[5] = 100; a[6] = p1;
    a[21] = 120; a[23] = 1; a[25] = 120; a[26] = p3;
    return a;
  };
  stateStore.applyReadResponse({ deviceId: dev.id, startAddr: 150, values: mkRegs(45, 70), configGeneration: 1, observationSeq: 1, nowMs: Date.now() - 120000 });
  stateStore.applyReadResponse({ deviceId: dev.id, startAddr: 150, values: mkRegs(48, 72), configGeneration: 1, observationSeq: 2, nowMs: Date.now() - 60000 });
  await histSvc.flushBatches();

  // Admin renames Tank 1 -> Overhead Tank, Tank 3 -> Underground Tank
  const adminUser = { userId: 'u-admin', username: 'superadmin', workspace: { portal: 'platform_admin', assignmentId: 'a1' }, activeAssignment: { id: 'a1', role: 'super_admin' }, assignments: [] };
  const r1 = await devicesSvc.renameTank(adminUser, dev.id, 1, 'Overhead Tank');
  const r3 = await devicesSvc.renameTank(adminUser, dev.id, 3, 'Underground Tank');
  assert.equal(r1.tankName, 'Overhead Tank');
  assert.equal(r3.tankName, 'Underground Tank');
  assert.equal(modbusWrites, 0, 'Renaming must NEVER trigger Modbus writes');

  // Unauthorized resident rename must fail
  const resUser = { userId: 'u-res', username: 'res1', activeRole: 'viewer', activeAssignment: { role: 'viewer', societyId: 'soc-other' }, assignments: [] };
  await assert.rejects(() => devicesSvc.renameTank(resUser, dev.id, 1, 'Hacked'), /Forbidden|Access denied/i);

  // Verify audit logs created
  const audits = await auditRepo.find();
  assert.equal(audits.filter((a) => a.actionType === 'TANK_RENAME').length, 2);

  await histSvc.onModuleDestroy();
  await ds1.destroy();

  // Simulate backend restart by reopening the SQLite file
  const ds2 = new DataSource({ type: 'sqlite', database: tmpDb, entities: APP_ENTITIES, synchronize: false });
  await ds2.initialize();
  const devAfter = await ds2.getRepository(Device).findOne({ where: { id: dev.id } });
  const histAfter = await ds2.getRepository(TankHistory).find({ where: { deviceId: dev.id } });
  assert.equal(devAfter.sensorSlots[0].tankName, 'Overhead Tank');
  assert.equal(devAfter.sensorSlots[1].tankName, 'Underground Tank');
  assert.equal(devAfter.slaveAddress, '04');
  assert.equal(histAfter.filter((h) => h.sensorSlot === 1).length, 2, 'Slot 1 history preserved');
  assert.equal(histAfter.filter((h) => h.sensorSlot === 3).length, 2, 'Slot 3 history preserved');
  await ds2.destroy();
  try { fs.unlinkSync(tmpDb); } catch {}
});
