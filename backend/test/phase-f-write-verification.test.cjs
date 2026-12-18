require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MockMqttBroker } = require('./fixtures/passive-modbus-broker.cjs');
const { CommunicationService } = require('../dist/communication/communication.service');
const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');

function buildFc03(slave, regs) {
  const body = [slave, 0x03, regs.length * 2];
  for (const r of regs) body.push((r >> 8) & 0xff, r & 0xff);
  const crc = computeModbusCrc16(body);
  return Buffer.from([...body, crc & 0xff, (crc >> 8) & 0xff]);
}

function makeDevice(overrides = {}) {
  return {
    id: overrides.id || 'dev-f',
    name: 'Slave 5',
    towerId: 't1',
    macAddress: 'SE-2026120105',
    topicDeviceId: 'SE-2026120105',
    slaveAddress: '5',
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    dataAddress: '251',
    registerCount: 1,
    fetchingInterval: 30000,
    autoPolling: false,
    isEnabled: true,
    configGeneration: 1,
    persistenceRevision: 0,
    pollResponseTimeoutMs: 500,
    lateResponseGraceMs: 0,
    holdingRegisters: {},
    registerStates: {},
    sensorSlots: [],
  };
}

test('Phase F: pre-write FC03 read completing after verified write does NOT overwrite newer stateStore value', async () => {
  const broker = new MockMqttBroker();
  const dev = makeDevice();
  const repo = {
    find: async () => [dev],
    findOne: async ({ where }) => (where?.id === dev.id ? dev : null),
    update: async () => ({ affected: 1 }),
  };
  const brok = {
    find: async () => [{ id: 'b1', host: '127.0.0.1', port: 1883, isConnected: true }],
    findOne: async () => ({ id: 'b1', host: '127.0.0.1', port: 1883, isConnected: true }),
    save: async (s) => s,
  };
  const svc = new CommunicationService(brok, repo);

  try {
    await svc.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 30));
    svc.onDeviceUpserted(dev);
    await new Promise((r) => setTimeout(r, 30));

    // Seed verified value 200 in stateStore (simulate write seq advancing)
    svc.stateStore.initializeDeviceState(dev, 1);
    svc.stateStore.applyReadResponse({
      deviceId: 'dev-f',
      startAddr: 251,
      values: [200],
      configGeneration: 1,
      observationSeq: svc.stateStore.nextObservationSeq(),
    });

    broker.slaves.push({
      handleFrame(topic, buf, publishFn) {
        if (!topic.includes('/MODBUS/REQ/')) return;
        if (buf[1] === 3) {
          // Simulate a pre-write read that was in flight while a write sequence advanced
          svc.lastWriteSeqByDevice.set('dev-f', (svc.lastWriteSeqByDevice.get('dev-f') ?? 0) + 1);
          setTimeout(() => publishFn('SE-2026120105/MODBUS/RES/5/9600/8/0/1', buildFc03(5, [300])), 10);
        }
      },
    });

    await svc.readRegisters(dev, 251, 1);
    const snap = svc.stateStore.getDeviceSnapshot('dev-f');
    assert.equal(snap.registers[251], 200, 'Stale pre-write FC03 read must not overwrite newer verified 200 with 300');
  } finally {
    svc.disconnect();
    svc.stateStore.clearTimers();
  }
});
