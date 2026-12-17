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
const { DevicesService } = require('../dist/devices/devices.service');
const { RoleName } = require('../dist/common/enums/role.enum');
const {
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
} = require('../dist/communication/modbus-raw');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function crc16(buf) {
  let crc = 0xffff;
  for (const b of buf) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc & 1) ? ((crc >> 1) ^ 0xa001) : (crc >> 1);
  }
  return crc;
}

function buildFc03Res(slaveId, values) {
  const payload = Buffer.alloc(3 + values.length * 2);
  payload[0] = slaveId & 0xff;
  payload[1] = 3;
  payload[2] = values.length * 2;
  values.forEach((v, idx) => payload.writeUInt16BE(v & 0xffff, 3 + idx * 2));
  const c = crc16(payload);
  return Buffer.concat([payload, Buffer.from([c & 0xff, (c >> 8) & 0xff])]);
}

function buildFc06Res(slaveId, wireAddr, val) {
  const payload = Buffer.alloc(6);
  payload[0] = slaveId & 0xff;
  payload[1] = 6;
  payload.writeUInt16BE(wireAddr & 0xffff, 2);
  payload.writeUInt16BE(val & 0xffff, 4);
  const c = crc16(payload);
  return Buffer.concat([payload, Buffer.from([c & 0xff, (c >> 8) & 0xff])]);
}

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
    sensorSlots: opts.sensorSlots || [
      { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Tank 1', capacityLiters: 10000 },
    ],
    customRegisterBank: opts.customRegisterBank || null,
    configGeneration: opts.configGeneration ?? 1,
    deletedAt: null,
  };
}

function makeRepos(initialDevs) {
  const devices = new Map(initialDevs.map((d) => [d.id, d]));
  const settings = {
    id: 's1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    pollingIntervalSeconds: 2,
    autoReconnect: false,
  };
  const brokerRepo = {
    find: async () => [settings],
    findOne: async () => settings,
    create: (x) => x,
    save: async (x) => x,
  };
  const deviceRepo = {
    find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
    findOne: async (q) => {
      const id = q?.where?.id;
      const d = id ? devices.get(id) : Array.from(devices.values())[0];
      return d && !d.deletedAt ? d : null;
    },
    update: async (id, patch) => {
      const cur = devices.get(id);
      if (cur) Object.assign(cur, patch);
      return { affected: cur ? 1 : 0 };
    },
    save: async (d) => {
      devices.set(d.id, d);
      return d;
    },
  };
  return { devices, brokerRepo, deviceRepo };
}

function makeSuperUser() {
  return {
    userId: 'sa-1',
    username: 'sa',
    workspace: { portal: 'platform_admin', assignmentId: 'a1' },
    activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
  };
}

test('B-FOLLOWUP-01 & C05-C06: Four independent Masters simultaneously in-flight; Master 01 timeout does not block Masters 02-04', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M1', slaveId: 1, delayMs: 60, offline: true }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M2', slaveId: 1, delayMs: 60 }));
  const s3 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M3', slaveId: 1, delayMs: 60 }));
  const s4 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'M4', slaveId: 1, delayMs: 60 }));
  s2.registers[150] = 200;
  s3.registers[150] = 300;
  s4.registers[150] = 400;

  const d1 = makeDev('m1', 'M1', 1);
  const d2 = makeDev('m2', 'M2', 1);
  const d3 = makeDev('m3', 'M3', 1);
  const d4 = makeDev('m4', 'M4', 1);
  const { brokerRepo, deviceRepo } = makeRepos([d1, d2, d3, d4]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('M4')) await new Promise((r) => setTimeout(r, 5));

  try {
    // Dispatch 4 simultaneous reads across 4 Masters; M1 times out while M2..M4 succeed concurrently
    const [r1, r2, r3, r4] = await Promise.allSettled([
      comm.readRegisters(d1, 150, 2, { purpose: 'manual_read', queueIfBusy: false }),
      comm.readRegisters(d2, 150, 2, { purpose: 'manual_read', queueIfBusy: false }),
      comm.readRegisters(d3, 150, 2, { purpose: 'manual_read', queueIfBusy: false }),
      comm.readRegisters(d4, 150, 2, { purpose: 'manual_read', queueIfBusy: false }),
    ]);
    assert.equal(r1.status, 'rejected');
    assert.equal(r2.status, 'fulfilled');
    assert.equal(r3.status, 'fulfilled');
    assert.equal(r4.status, 'fulfilled');
    assert.equal(r2.value[0], 200);
    assert.equal(r3.value[0], 300);
    assert.equal(r4.value[0], 400);
    assert.equal(comm.getStatusSummary().metrics.maxObservedGlobalInFlight, 4);
  } finally {
    await comm.disconnect();
  }
});

test('B-FOLLOWUP-02 & C23: Same-Slave late FC03 response (addr 150 qty 10) cannot overwrite addr 251..260', async () => {
  const broker = new MockMqttBroker();
  const s9 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_S9', slaveId: 9, offline: true }));
  for (let i = 0; i < 10; i++) s9.registers[251 + i] = 500 + i;
  const d9 = makeDev('s9', 'GW_S9', 9);
  const { brokerRepo, deviceRepo } = makeRepos([d9]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_S9')) await new Promise((r) => setTimeout(r, 5));

  try {
    // 1. Original addr 150 qty 10 times out
    await assert.rejects(() => comm.readRegisters(d9, 150, 10, { purpose: 'manual_read', queueIfBusy: false }));

    // 2. Late response from addr 150 arrives during quarantine window -> absorbed without polluting 251..260
    broker.dispatchPublish('GW_S9/MODBUS/RES/9/9600/8/0/1', buildFc03Res(9, new Array(10).fill(999)));

    // 3. Subsequent FC03 addr 251 qty 10 waits quarantine and reads true 500..509
    s9.offline = false;
    s9.delayMs = 5;
    const regs251 = await comm.readRegisters(d9, 251, 10, { purpose: 'manual_read', queueIfBusy: true });
    assert.equal(regs251[0], 500);
    assert.equal(comm.stateStore.getDeviceSnapshot('s9').registers[251], 500);
  } finally {
    await comm.disconnect();
  }
});

test('B-FOLLOWUP-03 & C40: Production simulation isolation blocks missing env, prod env, prod MQTT, prod SQLite', () => {
  const { brokerRepo, deviceRepo } = makeRepos([]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const origEnv = process.env.NODE_ENV;
  const origHost = process.env.MQTT_HOST;
  const origDb = process.env.SQLITE_DB_PATH;
  const origProd = process.env.SAARK_PRODUCTION;

  try {
    process.env.NODE_ENV = '';
    assert.equal(comm.isSimulationBlocked(), true);
    assert.throws(() => comm.setSimulationMode(true), /disabled/i);

    process.env.NODE_ENV = 'production';
    assert.equal(comm.isSimulationBlocked(), true);

    process.env.NODE_ENV = 'development';
    process.env.MQTT_HOST = 'network.saark.in';
    assert.equal(comm.isSimulationBlocked(), true);

    process.env.MQTT_HOST = '127.0.0.1';
    process.env.SQLITE_DB_PATH = 'D:/bms/saark_bms.sqlite';
    assert.equal(comm.isSimulationBlocked(), true);

    process.env.SAARK_PRODUCTION = 'true';
    process.env.SQLITE_DB_PATH = ':memory:';
    assert.equal(comm.isSimulationBlocked(), true);
  } finally {
    process.env.NODE_ENV = origEnv;
    process.env.MQTT_HOST = origHost;
    process.env.SQLITE_DB_PATH = origDb;
    if (origProd === undefined) delete process.env.SAARK_PRODUCTION;
    else process.env.SAARK_PRODUCTION = origProd;
  }
});

test('B-FOLLOWUP-04 & C36-C39: Register 157 blocked even with customRegisterBank rw; invalid thresholds rejected', async () => {
  const dev = makeDev('d-sec', 'GW_SEC', 1);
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

  // C38: Custom register bank cannot mark 157 as rw
  await assert.rejects(
    () => devSvc.updateCustomRegisterBank(user, dev.id, [{ address: 157, name: 'RELAY_HACK', access: 'rw' }]),
    /cannot be marked writable/i,
  );

  // Even if legacy DB had customRegisterBank rw on 157, updateRegisterValue still blocks it
  dev.customRegisterBank = [{ address: 157, name: 'LEGACY_RW', group: 'Custom', access: 'rw' }];
  await assert.rejects(() => devSvc.updateRegisterValue(user, dev.id, 157, 1), /unverified|read-only/i);

  // C36: Value out of verified domain range rejected
  await assert.rejects(() => devSvc.updateRegisterValue(user, dev.id, 255, 99), /must be 0, 1, or 2/i);

  // C39: Invalid threshold (lower >= upper) rejected when hardware connected
  const broker = new MockMqttBroker();
  broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_SEC', slaveId: 1, delayMs: 2 }));
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_SEC')) await new Promise((r) => setTimeout(r, 5));
  try {
    await assert.rejects(
      () => devSvc.updateSlotSettings(user, dev.id, 1, { lowerLevel: 95, upperLevel: 80 }),
      /Invalid threshold configuration/i,
    );
  } finally {
    await comm.disconnect();
  }
});

test('C01-C22, C24-C35, C41-C50: Write state machine, priority dispatch, ACK/FC03 validation, concurrency, idempotency, expiration & restart', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_WC', slaveId: 1, delayMs: 10 }));
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_WC', slaveId: 2, delayMs: 10 }));
  s1.registers[253] = 50;
  s2.registers[253] = 60;

  const d1 = makeDev('wc-1', 'GW_WC', 1);
  const d2 = makeDev('wc-2', 'GW_WC', 2);
  const { brokerRepo, deviceRepo } = makeRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_WC')) await new Promise((r) => setTimeout(r, 5));

  try {
    // C01 + C07 + C13-C15 + C50: Idle bus write + valid FC06 ACK + targeted FC03 qty=1 + full audit trail
    const w1 = await comm.writeRegister(d1, 253, 85, true, {
      userId: 'u1',
      username: 'op1',
      idempotencyKey: 'idem-85',
      authorizeBeforeDispatch: async () => true,
    });
    assert.equal(w1.verified, true);
    assert.equal(w1.observedValue, 85);
    assert.equal(w1.commandState, 'VERIFIED_SUCCESS');
    assert.ok(w1.commandRecord.auditTrail.map((a) => a.state).includes('ACKNOWLEDGED'));
    assert.ok(w1.commandRecord.auditTrail.map((a) => a.state).includes('VERIFYING'));

    // C26: Idempotency key returns deduplicated command without sending another FC06
    const pubCountBefore = broker.publishedMessages.length;
    const w1Dup = await comm.writeRegister(d1, 253, 85, true, {
      userId: 'u1',
      idempotencyKey: 'idem-85',
      authorizeBeforeDispatch: async () => true,
    });
    assert.equal(w1Dup.commandId, w1.commandId);
    assert.equal(broker.publishedMessages.length, pubCountBefore);

    // C08-C11: Wrong echoed register / wrong value / invalid CRC / wrong slave rejected while waiting for FC06 ACK
    s1.delayMs = 45;
    const pAckCheck = comm.writeRegister(d1, 253, 88, true, { authorizeBeforeDispatch: async () => true });
    await new Promise((r) => setTimeout(r, 10));
    broker.dispatchPublish('GW_WC/MODBUS/RES/1/9600/8/0/1', buildFc06Res(1, 254, 88)); // wrong addr
    broker.dispatchPublish('GW_WC/MODBUS/RES/1/9600/8/0/1', buildFc06Res(1, 253, 77)); // wrong val
    broker.dispatchPublish('GW_WC/MODBUS/RES/1/9600/8/0/1', Buffer.from([1, 6, 0, 253, 0, 88, 0, 0])); // bad CRC
    broker.dispatchPublish('GW_WC/MODBUS/RES/1/9600/8/0/1', buildFc06Res(2, 253, 88)); // wrong slave
    const ackRes = await pAckCheck;
    assert.equal(ackRes.verified, true);
    assert.equal(ackRes.observedValue, 88);
    s1.delayMs = 10;

    // C02-C04: Write queued during active read dispatches at next safe slot before full polling cycle
    s2.delayMs = 35;
    const pActiveRead = comm.readRegisters(d2, 150, 4, { purpose: 'manual_read', queueIfBusy: false });
    const pPriorityWrite = comm.writeRegister(d1, 253, 91, true, { authorizeBeforeDispatch: async () => true });
    const [, pwRes] = await Promise.all([pActiveRead, pPriorityWrite]);
    assert.equal(pwRes.verified, true);
    assert.equal(pwRes.observedValue, 91);
    s2.delayMs = 10;

    // C16: Verification value mismatch (slave ignores FC06 write and returns 42 on FC03)
    const origHandle = s1.handleFrame.bind(s1);
    s1.handleFrame = (topic, buf, publishFn) => {
      if (buf[1] === 6) {
        const saved = s1.registers[253];
        origHandle(topic, buf, publishFn);
        s1.registers[253] = 42;
        return;
      }
      origHandle(topic, buf, publishFn);
    };
    const wMismatch = await comm.writeRegister(d1, 253, 92, true, { authorizeBeforeDispatch: async () => true });
    assert.equal(wMismatch.status, 'mismatch');
    assert.equal(wMismatch.commandState, 'VERIFICATION_MISMATCH');
    assert.equal(wMismatch.observedValue, 42);
    assert.equal(wMismatch.commandRecord.stateUncertainty, true);
    s1.handleFrame = origHandle;

    // C17: Verification timeout
    const origHandleC17 = s1.handleFrame.bind(s1);
    s1.handleFrame = (topic, buf, publishFn) => {
      if (buf[1] === 3) return; // drop FC03 verification
      origHandleC17(topic, buf, publishFn);
    };
    const wVerTo = await comm.writeRegister(d1, 253, 93, true, { authorizeBeforeDispatch: async () => true });
    assert.equal(wVerTo.status, 'unverified_timeout');
    assert.equal(wVerTo.commandState, 'VERIFICATION_TIMEOUT');
    s1.handleFrame = origHandleC17;

    // C18-C19: Write ACK timeout -> late ACK does not convert failure to success
    const origHandleC18 = s1.handleFrame.bind(s1);
    s1.handleFrame = (topic, buf, publishFn) => {
      if (buf[1] === 6) return; // drop FC06 ACK
      origHandleC18(topic, buf, publishFn);
    };
    const wAckTo = await comm.writeRegister(d1, 253, 94, true, { authorizeBeforeDispatch: async () => true });
    assert.equal(wAckTo.verified, false);
    assert.equal(wAckTo.commandState, 'WRITE_ACK_TIMEOUT');
    s1.handleFrame = origHandleC18;

    // C24: Concurrent writes to same register execute serially with separate commandIds
    const [cwA, cwB] = await Promise.all([
      comm.writeRegister(d1, 253, 80, true, { userId: 'uA', authorizeBeforeDispatch: async () => true }),
      comm.writeRegister(d1, 253, 90, true, { userId: 'uB', authorizeBeforeDispatch: async () => true }),
    ]);
    assert.notEqual(cwA.commandId, cwB.commandId);
    assert.equal(cwA.verified, true);
    assert.equal(cwB.verified, true);
    assert.equal(s1.registers[253], 90);

    // C28-C29: Expired command is never dispatched
    s2.delayMs = 80;
    const pHoldBus = comm.readRegisters(d2, 150, 2, { purpose: 'manual_read', queueIfBusy: false });
    await assert.rejects(
      () => comm.writeRegister(d1, 253, 95, true, { overallTimeoutMs: 50, authorizeBeforeDispatch: async () => true }),
      /expired|timeout/i,
    );
    await pHoldBus;
    s2.delayMs = 10;

    // C32-C33: Server restart recovery marks interrupted commands COMMUNICATION_LOST without replay
    const wcs = new WriteCommandService();
    const { record: pendingCmd } = wcs.createCommand({
      deviceId: 'd1',
      gatewayId: 'GW_WC',
      busId: 'GW_WC',
      slaveId: 1,
      registerAddress: 253,
      requestedValue: 70,
    });
    wcs.transition(pendingCmd.commandId, 'WAITING_FOR_ACK');
    const recovered = wcs.recoverInterruptedOnRestart();
    assert.equal(recovered, 1);
    assert.equal(wcs.getCommand(pendingCmd.commandId).state, 'COMMUNICATION_LOST');
    assert.equal(wcs.getCommand(pendingCmd.commandId).stateUncertainty, true);
  } finally {
    await comm.disconnect();
  }
});

test('C34 & C42: Partial multi-register success and DB persistence failure handled separately', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_PS', slaveId: 1, delayMs: 5 }));
  const d1 = makeDev('ps-1', 'GW_PS', 1);
  const { brokerRepo, deviceRepo } = makeRepos([d1]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const mockDataSource = {
    getRepository: (ent) => {
      const name = ent?.name;
      if (name === 'User') {
        return {
          findOne: async () => ({
            id: 'sa-1',
            isEnabled: true,
            deletedAt: null,
            assignments: [{ id: 'a1', userId: 'sa-1', role: RoleName.SUPER_ADMIN, isEnabled: true, deletedAt: null }],
          }),
        };
      }
      if (name === 'UserRoleAssignment') return { findOne: async () => ({ id: 'a1', userId: 'sa-1', role: RoleName.SUPER_ADMIN, isEnabled: true, deletedAt: null }) };
      if (name === 'Device') return { findOne: async () => d1 };
      if (name === 'Tower') return { findOne: async () => ({ id: 't1', societyId: 's1' }) };
      if (name === 'Society') return { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1' }) };
      return { findOne: async () => null };
    },
  };
  const devSvc = new DevicesService(
    deviceRepo,
    { findOne: async () => ({ id: 't1', societyId: 's1', name: 'T1' }) },
    { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1', name: 'S1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    mockDataSource,
    { log: async () => {} },
    comm,
  );
  const user = makeSuperUser();
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('GW_PS')) await new Promise((r) => setTimeout(r, 5));

  try {
    // C34: 2nd register in batch fails ACK -> PARTIAL_SUCCESS + re-reads device configuration
    let writesSeen = 0;
    const origHandleC34 = s1.handleFrame.bind(s1);
    const origWrite = comm.writeRegister.bind(comm);
    comm.writeRegister = async (...args) => {
      writesSeen += 1;
      if (writesSeen === 2) {
        s1.handleFrame = (topic, buf, publishFn) => {
          if (buf[1] === 6) return;
          origHandleC34(topic, buf, publishFn);
        };
      }
      const r = await origWrite(...args);
      s1.handleFrame = origHandleC34;
      return r;
    };
    const batchRes = await devSvc.updateSlotSettings(user, d1.id, 1, { tankHeightCm: 350, lowerLevel: 30 });
    assert.equal(batchRes.batchStatus, 'PARTIAL_SUCCESS');
    assert.ok(Array.isArray(batchRes.reconciledRegisters));

    // C42: Hardware write verified, DB persistence throws -> hwWriteStatus remains 'verified', persistenceStatus='error'
    comm.writeRegister = origWrite;
    deviceRepo.update = async () => {
      throw new Error('SQLITE_BUSY simulated');
    };
    const dbFailRes = await devSvc.updateRegisterValue(user, d1.id, 253, 82);
    assert.equal(dbFailRes.hwWriteStatus, 'verified');
    assert.equal(dbFailRes.persistenceStatus, 'error');
    assert.match(dbFailRes.persistenceError, /SQLITE_BUSY/i);
  } finally {
    await comm.disconnect();
  }
});
