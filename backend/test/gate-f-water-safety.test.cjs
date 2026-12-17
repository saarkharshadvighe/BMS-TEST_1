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
const { DevicesService } = require('../dist/devices/devices.service');
const { RoleName } = require('../dist/common/enums/role.enum');
const {
  SAARK_WLM_STD_V1,
  buildDataHRegisterInventory,
  getRegisterProfile,
} = require('../dist/communication/register-profile');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeDev(id, topicDeviceId, slaveAddress, opts = {}) {
  return {
    id,
    towerId: 't1',
    name: id,
    topicDeviceId,
    macAddress: topicDeviceId,
    slaveAddress: String(slaveAddress),
    fetchingInterval: 200,
    dataAddress: '150',
    registerCount: 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: false,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: [],
    sensorSlots: opts.sensorSlots || [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: opts.capacityLiters ?? 10000 },
      { slotNumber: 2, connected: true, sensorType: 'Hydrostatic', tankName: 'Tank 2', capacityLiters: 5000 },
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

function makeSuperUser() {
  return {
    userId: 'sa-1',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
  };
}

test('F01-F05, F26: DATA.h register inventory, unknown profile fails closed, reg 157 & 375-377 blocked', async () => {
  const inv = buildDataHRegisterInventory();
  assert.equal(SAARK_WLM_STD_V1.supportedSensorCount, 8);
  assert.deepEqual(SAARK_WLM_STD_V1.supportedFunctionCodes, [3, 6]);
  assert.deepEqual(SAARK_WLM_STD_V1.blockedFunctionCodes, [16]);
  assert.equal(getRegisterProfile('unknown-model-v9'), null);

  const reg157 = inv.find((r) => r.declaredAddress === 157);
  assert.equal(reg157.permission, 'blocked');
  assert.equal(reg157.verificationStatus, 'BLOCKED');

  const reg375 = inv.find((r) => r.declaredAddress === 375);
  assert.equal(reg375.permission, 'blocked');
  assert.equal(reg375.verificationStatus, 'BLOCKED');

  const reg253 = inv.find((r) => r.declaredAddress === 253);
  assert.equal(reg253.permission, 'rw');
  assert.equal(reg253.verificationStatus, 'VERIFIED');

  const dev = makeDev('d-inv', 'GW_F1', 1);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const devSvc = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 't1', societyId: 's1', name: 'T1' }) },
    { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1', name: 'S1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    null,
    { log: async () => {} },
    comm,
  );
  const user = makeSuperUser();
  await assert.rejects(() => devSvc.updateRegisterValue(user, dev.id, 157, 1), /read-only|unverified/i);
  await assert.rejects(() => devSvc.updateRegisterValue(user, dev.id, 376, 1), /read-only|unverified/i);
});

test('F06-F25: Channel isolation, measured vs calculated water level, unknown geometry & motorStatus separation', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_F2', slaveId: 1, delayMs: 5 }));
  // Channel 1 (151..158): measured distance=120, measured waterCm=180, measured pct=60, fault=0, conn=1, relay=1
  s1.registers[152] = 0; // fault=0
  s1.registers[153] = 1; // conn=1
  s1.registers[154] = 120; // Distance1 = 120 cm
  s1.registers[155] = 180; // Water_level_CM_1 = 180 cm
  s1.registers[156] = 60; // Water_level_PCT_1 = 60%
  s1.registers[158] = 1; // RELAY_ON_OFF_STATUS_1 = 1
  // Channel 2 (161..168): completely different values, fault=1, conn=0, pct=0
  s1.registers[162] = 1;
  s1.registers[163] = 0;
  s1.registers[164] = 290;
  s1.registers[165] = 0;
  s1.registers[166] = 0;
  s1.registers[168] = 0;

  const dev = makeDev('d-f2', 'GW_F2', 1, { capacityLiters: 0 }); // unknown geometry/capacity for slot 1
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const devSvc = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 't1', societyId: 's1', name: 'T1' }) },
    { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1', name: 'S1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    null,
    { log: async () => {} },
    comm,
  );
  const user = makeSuperUser();
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_F2')) await new Promise((r) => setTimeout(r, 5));

  try {
    await comm.readRegisters(dev, 150, 20, { purpose: 'manual_read', queueIfBusy: true });
    const dash = await devSvc.getTanksDashboard(user, dev.id);
    const t1 = dash.tanks[0];
    const t2 = dash.tanks[1];

    // F16-F19: Measured distance & water level preserved independently; unknown capacity -> calculatedVolumeLiters=null
    assert.equal(t1.measuredDistanceCm, 120);
    assert.equal(t1.measuredWaterLevelCm, 180);
    assert.equal(t1.measuredLevelPercent, 60);
    assert.equal(t1.calculatedVolumeLiters, null);
    assert.equal(t1.relayOn, true);
    assert.equal(t1.motorStatus, 'UNKNOWN'); // F24-F25: relayOn=true never proves motor running

    // F07, F12, F20, F21: Channel 2 isolated from Channel 1; real 0% valid; fault=FAULT; conn=DISCONNECTED
    assert.equal(t2.measuredLevelPercent, 0);
    assert.equal(t2.faultState, 'FAULT');
    assert.equal(t2.sensorConnectState, 'DISCONNECTED');
    assert.equal(t2.relayOn, false);
    assert.equal(t2.motorStatus, 'UNKNOWN');
  } finally {
    await comm.disconnect();
  }
});
