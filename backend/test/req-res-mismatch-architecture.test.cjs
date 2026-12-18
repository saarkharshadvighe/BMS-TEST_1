require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MockMqttBroker } = require('./fixtures/passive-modbus-broker.cjs');
const { CommunicationService } = require('../dist/communication/communication.service');
const {
  computeModbusCrc16,
  extractModbusRtuFrames,
} = require('../dist/communication/modbus-raw');

function withCrc(payloadWithoutCrc) {
  const crc = computeModbusCrc16(payloadWithoutCrc);
  return Buffer.from([...payloadWithoutCrc, crc & 0xff, (crc >> 8) & 0xff]);
}

function buildFc03Response(slaveId, regs) {
  const body = [slaveId, 0x03, regs.length * 2];
  for (const val of regs) {
    body.push((val >> 8) & 0xff, val & 0xff);
  }
  return withCrc(body);
}

function buildFc06Response(slaveId, wireAddr, val) {
  return withCrc([
    slaveId,
    0x06,
    (wireAddr >> 8) & 0xff,
    wireAddr & 0xff,
    (val >> 8) & 0xff,
    val & 0xff,
  ]);
}

function makeDevice(overrides = {}) {
  return {
    id: overrides.id || 'dev-1',
    name: overrides.name || 'Dev 1',
    towerId: overrides.towerId || 'tower-1',
    macAddress: overrides.macAddress || 'SE-2026120105',
    topicDeviceId: overrides.topicDeviceId || 'SE-2026120105',
    slaveAddress: String(overrides.slaveAddress ?? '1'),
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    dataAddress: String(overrides.dataAddress ?? '150'),
    registerCount: overrides.registerCount ?? 4,
    fetchingInterval: overrides.fetchingInterval ?? 5000,
    autoPolling: false,
    isEnabled: true,
    configGeneration: 1,
    persistenceRevision: 0,
    pollResponseTimeoutMs: overrides.pollResponseTimeoutMs ?? null,
    lateResponseGraceMs: overrides.lateResponseGraceMs ?? null,
    holdingRegisters: {},
    registerStates: {},
    sensorSlots: [],
  };
}

function createHarness(devices) {
  const repo = {
    find: async () => devices,
    findOne: async ({ where }) => devices.find((d) => d.id === where?.id) || null,
    update: async () => ({ affected: 1 }),
  };
  const brokerSettings = {
    id: 'broker-1',
    host: '127.0.0.1',
    port: 1883,
    protocol: 'mqtt',
    isConnected: true,
  };
  const brokerRepo = {
    findOne: async () => brokerSettings,
    save: async (s) => s,
  };
  return new CommunicationService(repo, brokerRepo);
}

test('extractModbusRtuFrames splits concatenated FC06 + FC03 frames with valid CRCs', () => {
  const fc06 = buildFc06Response(5, 251, 300);
  const fc03a = buildFc03Response(5, [300]);
  const fc03b = buildFc03Response(5, [300, 50, 90, 20, 0, 0, 500]);
  const combined = Buffer.concat([fc06, fc03a, fc03b]);

  const res = extractModbusRtuFrames(combined);
  assert.equal(res.classification, 'VALID_MULTI_FRAME_PAYLOAD');
  assert.equal(res.frames.length, 3);
  assert.equal(res.frames[0].decoded.functionCode, 6);
  assert.equal(res.frames[0].decoded.writeValue, 300);
  assert.equal(res.frames[1].decoded.functionCode, 3);
  assert.deepEqual(res.frames[1].decoded.registers, [300]);
  assert.equal(res.frames[2].decoded.functionCode, 3);
  assert.deepEqual(res.frames[2].decoded.registers, [300, 50, 90, 20, 0, 0, 500]);
});

test('extractModbusRtuFrames rejects corrupted payload when zero valid frames exist', () => {
  const bad = Buffer.from([0x05, 0x03, 0x04, 0x00, 0x01, 0x00, 0x02, 0xff, 0xff]);
  const res = extractModbusRtuFrames(bad);
  assert.equal(res.frames.length, 0);
  assert.equal(res.classification, 'INVALID_CRC');
});

test('concatenated MQTT RES packet settles matching FC03 read instead of failing CRC', async () => {
  const broker = new MockMqttBroker();
  const dev5 = makeDevice({ id: 'dev-5', name: 'Slave 5', slaveAddress: '5', registerCount: 4 });
  const svc = createHarness([dev5]);

  try {
    await svc.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 25));
    svc.onDeviceUpserted(dev5);

    broker.slaves.push({
      handleFrame(topic, _buf, publishFn) {
        if (topic.includes('/MODBUS/REQ/5/')) {
          const fc06 = buildFc06Response(5, 251, 300);
          const fc03 = buildFc03Response(5, [11, 22, 33, 44]);
          publishFn(
            'SE-2026120105/MODBUS/RES/5/9600/8/0/1',
            Buffer.concat([fc06, fc03]),
          );
        }
      },
    });

    const regs = await svc.readRegisters(dev5, 150, 4);
    assert.deepEqual(regs, [11, 22, 33, 44]);
    assert.equal(svc.getStatusSummary().metrics.invalidRes, 0);
    assert.ok(svc.getStatusSummary().metrics.concatenatedPayloads >= 1);
  } finally {
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});

test('gateway RES topic slave overwrite isolates late Slave 9 FC03 without corrupting Slave 8', async () => {
  const broker = new MockMqttBroker();
  const dev8 = makeDevice({ id: 'dev-8', name: 'Slave 8', slaveAddress: '8', registerCount: 4, pollResponseTimeoutMs: 800, lateResponseGraceMs: 0 });
  const dev9 = makeDevice({ id: 'dev-9', name: 'Slave 9', slaveAddress: '9', registerCount: 4, pollResponseTimeoutMs: 500, lateResponseGraceMs: 0 });
  const svc = createHarness([dev8, dev9]);

  try {
    await svc.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 25));
    svc.onDeviceUpserted(dev8);
    svc.onDeviceUpserted(dev9);

    // Step 1: Slave 9 times out
    await assert.rejects(
      () => svc.readRegisters(dev9, 150, 4),
      /timed out/i,
    );

    // Wait for postTimeoutGuardMs (500ms in test)
    await new Promise((r) => setTimeout(r, 550));

    // Step 2: Slave 8 is now inFlight; gateway publishes Slave 9's late reply on RES/8 (topic overwrite),
    // followed by Slave 8's actual reply on RES/8.
    broker.slaves.push({
      handleFrame(topic, _buf, publishFn) {
        if (topic.includes('/MODBUS/REQ/8/')) {
          setTimeout(() => {
            publishFn(
              'SE-2026120105/MODBUS/RES/8/9600/8/0/1',
              buildFc03Response(9, [901, 902, 903, 904]),
            );
          }, 15);
          setTimeout(() => {
            publishFn(
              'SE-2026120105/MODBUS/RES/8/9600/8/0/1',
              buildFc03Response(8, [801, 802, 803, 804]),
            );
          }, 40);
        }
      },
    });

    const regs8 = await svc.readRegisters(dev8, 150, 4);
    assert.deepEqual(regs8, [801, 802, 803, 804]);

    const snap9 = svc.stateStore.getDeviceSnapshot('dev-9');
    assert.notEqual(snap9?.registers?.['150'], 901, 'Post-hard-timeout late response must remain quarantined');
    const metrics = svc.getStatusSummary().metrics;
    assert.ok(metrics.unexpectedSlaveFrames >= 1, 'Wrong-slave frame counted as unexpectedSlaveFrames');
    assert.ok(metrics.unmatchedRes >= 1, 'Wrong-slave frame classified as unmatchedRes');
  } finally {
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});

test('same-slave ambiguity fails closed when a second request was dispatched before late response', async () => {
  const broker = new MockMqttBroker();
  const dev5 = makeDevice({ id: 'dev-5', name: 'Slave 5', slaveAddress: '5', registerCount: 4, pollResponseTimeoutMs: 500, lateResponseGraceMs: 0 });
  const svc = createHarness([dev5]);

  try {
    await svc.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 25));
    svc.onDeviceUpserted(dev5);

    // 1st request to Slave 5 times out
    await assert.rejects(
      () => svc.readRegisters(dev5, 150, 4),
      /timed out/i,
    );
    await new Promise((r) => setTimeout(r, 550));

    // 2nd request to SAME Slave 5 also times out -> marks previous signature ambiguous
    await assert.rejects(
      () => svc.readRegisters(dev5, 150, 4),
      /timed out/i,
    );

    // Now an old/ambiguous Slave 5 response arrives -> must NOT be accepted
    broker.dispatchPublish(
      'SE-2026120105/MODBUS/RES/5/9600/8/0/1',
      buildFc03Response(5, [555, 556, 557, 558]),
    );
    await new Promise((r) => setTimeout(r, 60));

    const snap5 = svc.stateStore.getDeviceSnapshot('dev-5');
    assert.notEqual(snap5?.registers?.['150'], 555);
    const metrics = svc.getStatusSummary().metrics;
    assert.equal(metrics.acceptedLateResponses, 0);
    assert.ok(metrics.lateRes >= 1);
  } finally {
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});
