// Phase 1: Transaction Lifecycle, Write Queue, Validation & Recovery Tests
// Strictly isolated: MockMqttBroker + PassiveModbusSlave + in-memory repos.
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '120';
process.env.WRITE_TIMEOUT_MS = '140';
process.env.POST_TIMEOUT_GUARD_MS = '80';
process.env.LATE_RESPONSE_WINDOW_MS = '400';
process.env.WRITE_QUEUE_CAP = '4';
process.env.MAX_WRITE_BURST = '4';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeRepos(initialDevices = []) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  const settings = {
    id: 'settings-1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_P1_TEST',
  };
  const brokerRepo = { find: async () => [settings], create: (x) => x, save: async (x) => x };
  const deviceRepo = {
    find: async () => Array.from(devices.values()),
    findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
    update: async (id, patch) => {
      const d = devices.get(id);
      if (d) Object.assign(d, patch);
      return { affected: d ? 1 : 0 };
    },
  };
  return { brokerRepo, deviceRepo, devices };
}

function makeDev(id = 'dev-1', tid = 'WM_P1', slave = '1') {
  return {
    id,
    towerId: 't1',
    name: id,
    topicDeviceId: tid,
    slaveAddress: slave,
    fetchingInterval: 5000,
    dataAddress: '150',
    registerCount: 5,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: false,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0),
    deletedAt: null,
  };
}

function buildFc03Res(slaveId, values, badCrc = false) {
  const frame = [slaveId & 0xff, 0x03, (values.length * 2) & 0xff];
  for (const v of values) frame.push((v >> 8) & 0xff, v & 0xff);
  const crc = computeModbusCrc16(frame);
  frame.push(badCrc ? ((crc ^ 0xff) & 0xff) : (crc & 0xff), (crc >> 8) & 0xff);
  return Buffer.from(frame);
}

function buildFc06Res(slaveId, addr, val) {
  const frame = [slaveId & 0xff, 0x06, (addr >> 8) & 0xff, addr & 0xff, (val >> 8) & 0xff, val & 0xff];
  const crc = computeModbusCrc16(frame);
  frame.push(crc & 0xff, (crc >> 8) & 0xff);
  return Buffer.from(frame);
}

test('Phase 1 Lifecycle: Modbus exception, read timeout, publish failure, and duplicate RES', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_LIFE', slaveId: 1, delayMs: 5, exceptionCode: 2 }));
  const dev = makeDev('d-life', 'WM_LIFE');
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected()) await new Promise((r) => setTimeout(r, 10));

  // Matching Modbus exception
  await assert.rejects(() => comm.readRegisters(dev, 150, 5), /Modbus exception 0x2/);

  // Duplicate response settles once
  slave.exceptionCode = null;
  slave.duplicateCount = 2;
  slave.registers[150] = 88;
  const regs = await comm.readRegisters(dev, 150, 5);
  assert.equal(regs[0], 88);
  await new Promise((r) => setTimeout(r, 20)); // drain duplicate frame before next read

  // Read timeout settles cleanly
  slave.duplicateCount = 1;
  slave.offline = true;
  await assert.rejects(() => comm.readRegisters(dev, 150, 5), /FC03 timed out/);
  await new Promise((r) => setTimeout(r, 95)); // allow guard to clear

  // Publish failure releases resources safely
  slave.offline = false;
  const origPub = comm.client.publish.bind(comm.client);
  comm.client.publish = (_t, _p, _o, cb) => cb(new Error('Simulated broker write error'));
  await assert.rejects(() => comm.readRegisters(dev, 150, 5), /Simulated broker write error/);
  comm.client.publish = origPub;

  // Bus is clean and usable right after publish failure
  const okAfterErr = await comm.readRegisters(dev, 150, 5);
  assert.equal(okAfterErr[0], 88);
  comm.disconnect();
});

test('Phase 1 Write Queue: FIFO ordering, overflow cap, post-timeout recovery, and burst fairness', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_WQ', slaveId: 1, delayMs: 10 }));
  const dev = makeDev('d-wq', 'WM_WQ');
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected()) await new Promise((r) => setTimeout(r, 10));

  // Queue cap = 4; fill 4 queued items synchronously, 5th must reject with overload error
  slave.delayMs = 35;
  const p0 = comm.writeRegister(dev, 251, 10, false, { internalSystemReason: 'phase1_test' });
  const p1 = comm.writeRegister(dev, 251, 20, false, { internalSystemReason: 'phase1_test' });
  const p2 = comm.writeRegister(dev, 251, 30, false, { internalSystemReason: 'phase1_test' });
  const p3 = comm.writeRegister(dev, 251, 40, false, { internalSystemReason: 'phase1_test' });
  const p4 = comm.writeRegister(dev, 251, 50, false, { internalSystemReason: 'phase1_test' });
  await assert.rejects(() => p4, /write queue full/);

  // Normal read yields or sees bus busy while writes are active/queued (burst fairness)
  await assert.rejects(
    () => comm.readRegisters(dev, 150, 5),
    /(RS485 bus busy|yielded to pending write)/,
  );

  const results = await Promise.all([p0, p1, p2, p3]);
  assert.ok(results.every((r) => r.status === 'verified'));
  assert.equal(slave.registers[251], 40, 'FIFO order preserved so last write wins');

  // FC06 queued during FC03 timeout executes after post-timeout guard
  slave.offline = true;
  const timedOutRead = comm.readRegisters(dev, 150, 5);
  const queuedAfterTimeout = comm.writeRegister(dev, 252, 777, true, { internalSystemReason: 'phase1_test' });
  await assert.rejects(() => timedOutRead, /timed out/);
  slave.offline = false;
  slave.delayMs = 5;
  const afterTimeoutRes = await queuedAfterTimeout;
  assert.equal(afterTimeoutRes.status, 'verified');
  assert.equal(slave.registers[252], 777);
  comm.disconnect();
});

test('Phase 1 Validation & Guard: rejects bad CRC, wrong slave/gateway/FC/byteCount/FC06-value, and late RES', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_VAL', slaveId: 1, delayMs: 40 }));
  const dev = makeDev('d-val', 'WM_VAL');
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected()) await new Promise((r) => setTimeout(r, 10));

  // Unsolicited response does not crash or modify data
  broker.dispatchPublish('WM_VAL/MODBUS/RES/1/9600/8/0/1', buildFc03Res(1, [999, 999]));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(comm.getStatusSummary().metrics.unmatchedRes >= 1, true);

  // During active FC03, inject invalid CRC, wrong slave, wrong gateway, wrong FC, wrong byte count
  slave.registers[150] = 55;
  const readP = comm.readRegisters(dev, 150, 2);
  setTimeout(() => {
    broker.dispatchPublish('WM_VAL/MODBUS/RES/1/9600/8/0/1', buildFc03Res(1, [1, 2], true)); // bad CRC
    broker.dispatchPublish('WM_VAL/MODBUS/RES/2/9600/8/0/1', buildFc03Res(2, [1, 2])); // wrong slave
    broker.dispatchPublish('WM_OTHER/MODBUS/RES/1/9600/8/0/1', buildFc03Res(1, [1, 2])); // wrong GW
    broker.dispatchPublish('WM_VAL/MODBUS/RES/1/9600/8/0/1', buildFc06Res(1, 150, 1)); // wrong FC
    broker.dispatchPublish('WM_VAL/MODBUS/RES/1/9600/8/0/1', buildFc03Res(1, [1, 2, 3])); // wrong qty
  }, 10);

  const validRegs = await readP;
  assert.equal(validRegs[0], 55, 'Active transaction survived invalid/mismatched packets');

  // Wrong FC06 echoed value is rejected -> write timeout -> read-back sees actual value 0 -> unknown
  slave.offline = true;
  const writeP = comm.writeRegister(dev, 255, 111, false, { internalSystemReason: 'phase1_test' });
  setTimeout(() => {
    broker.dispatchPublish('WM_VAL/MODBUS/RES/1/9600/8/0/1', buildFc06Res(1, 255, 999)); // wrong echoed value
  }, 15);
  const wOut = await writeP;
  assert.equal(wOut.status, 'unknown', 'Mismatched FC06 value rejected; read-back timed out -> unknown');
  await new Promise((r) => setTimeout(r, 95));

  // Late response after timeout is logged as lateRes and ignored
  slave.offline = false;
  slave.delayMs = 170; // > 120ms timeout
  await assert.rejects(() => comm.readRegisters(dev, 150, 2), /timed out/);
  for (let i = 0; i < 15 && comm.getStatusSummary().metrics.lateRes < 1; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(comm.getStatusSummary().metrics.lateRes >= 1, true);
  comm.disconnect();
});

test('Phase 1 Connection Lifecycle: disconnect settles active/queued ops, reconnect does not replay stale writes', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_DISC', slaveId: 1, delayMs: 80 }));
  const dev = makeDev('d-disc', 'WM_DISC');
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected()) await new Promise((r) => setTimeout(r, 10));

  const activeRead = comm.readRegisters(dev, 150, 2);
  const queuedWrite = comm.writeRegister(dev, 260, 444, false, { internalSystemReason: 'phase1_test' });

  comm.disconnect();
  await assert.rejects(() => activeRead, /MQTT disconnected/);
  await assert.rejects(() => queuedWrite, /MQTT disconnected/);

  // Reconnect must NOT replay the cancelled write
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(slave.registers[260], 0, 'Stale write was NOT replayed after reconnect');

  // Shutdown blocks any further publishing
  comm.onModuleDestroy();
  await assert.rejects(() => comm.readRegisters(dev, 150, 2), /not connected/);
});
