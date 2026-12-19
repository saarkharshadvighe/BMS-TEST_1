require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_JITTER_MAX_MS = '50';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');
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
    pollingIntervalMs: overrides.pollingIntervalMs ?? overrides.fetchingInterval ?? 5000,
    autoPolling: overrides.autoPolling ?? false,
    isEnabled: true,
    configGeneration: 1,
    persistenceRevision: 0,
    pollResponseTimeoutMs: overrides.pollResponseTimeoutMs ?? null,
    lateResponseGraceMs: overrides.lateResponseGraceMs ?? null,
    writeAckTimeoutMs: overrides.writeAckTimeoutMs ?? null,
    writeVerificationTimeoutMs: overrides.writeVerificationTimeoutMs ?? null,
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
    find: async () => [brokerSettings],
    findOne: async () => brokerSettings,
    save: async (s) => s,
  };
  return new CommunicationService(brokerRepo, repo);
}

function waitFor(fn, timeoutMs = 4000, intervalMs = 15) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (fn()) return resolve(true);
      if (Date.now() - start >= timeoutMs) {
        return reject(new Error(`waitFor timed out after ${timeoutMs}ms`));
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

test('Phase B: known live capture 0A 03 02 00 FA 9D C6 & mixed multi-frame boundary cases', () => {
  const known = Buffer.from([0x0a, 0x03, 0x02, 0x00, 0xfa, 0x9d, 0xc6]);
  const singleRes = extractModbusRtuFrames(known);
  assert.equal(singleRes.classification, 'VALID_SINGLE_FRAME');
  assert.equal(singleRes.frames.length, 1);
  assert.equal(singleRes.frames[0].decoded.slaveId, 10);
  assert.equal(singleRes.frames[0].decoded.functionCode, 3);
  assert.deepEqual(singleRes.frames[0].decoded.registers, [250]);

  // FC03 + FC06 + Exception (3 concatenated valid frames from different slaves)
  const fc03 = buildFc03Response(4, [100, 200]);
  const fc06 = buildFc06Response(10, 251, 200);
  const exc = withCrc([0x02, 0x83, 0x02]);
  const multi = extractModbusRtuFrames(Buffer.concat([fc03, fc06, exc]));
  assert.equal(multi.classification, 'VALID_MULTI_FRAME_PAYLOAD');
  assert.equal(multi.frames.length, 3);
  assert.equal(multi.frames[2].decoded.isException, true);

  // Valid frame followed by corrupted CRC frame -> extracts 1st valid frame cleanly
  const bad = Buffer.from([0x05, 0x03, 0x02, 0x00, 0x01, 0xff, 0xff]);
  const partialValid = extractModbusRtuFrames(Buffer.concat([fc03, bad]));
  assert.equal(partialValid.frames.length, 1);
  assert.equal(partialValid.frames[0].decoded.slaveId, 4);

  // Unsupported function code
  const unsup = Buffer.from([0x05, 0x10, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  assert.equal(extractModbusRtuFrames(unsup).classification, 'UNSUPPORTED_FUNCTION');
});

test('Phase C: monotonic deadlines remain immune to wall-clock Date.now() jumps', async () => {
  const broker = new MockMqttBroker();
  const dev = makeDevice({
    id: 'dev-mono',
    slaveAddress: '5',
    pollResponseTimeoutMs: 120,
    lateResponseGraceMs: 0,
  });
  const svc = createHarness([dev]);
  const origDateNow = Date.now;

  try {
    await svc.connect(() => broker.createClient());
    await waitFor(() => svc.getStatusSummary().brokerState === 'CONNECTED', 1500);
    svc.onDeviceUpserted(dev);
    await waitFor(() => svc.isGatewaySubscriptionReady('SE-2026120105'), 1500);

    // Jump wall clock BACKWARD by 1 hour mid-transaction
    Date.now = () => origDateNow() - 3600_000;
    const t0 = performance.now();
    await assert.rejects(() => svc.readRegisters(dev, 150, 4), /timed out/i);
    const elapsed = performance.now() - t0;
    assert.ok(elapsed >= 100 && elapsed < 1000, `Expected monotonic ~120ms timeout, got ${elapsed}ms`);

    // Jump wall clock FORWARD by 1 hour -> guardUntilMonoMs must STILL protect the bus!
    Date.now = () => origDateNow() + 3600_000;
    await assert.rejects(
      () => svc.readRegisters(dev, 150, 4),
      /recovery guard/i,
    );
  } finally {
    Date.now = origDateNow;
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});

test('Phase C: FC06 ACK timeout reserves scheduler verification ownership against competing polls/reads', async () => {
  const broker = new MockMqttBroker();
  const dev1 = makeDevice({
    id: 'dev-1',
    name: 'Slave 1',
    slaveAddress: '1',
    writeAckTimeoutMs: 100,
    writeVerificationTimeoutMs: 500,
    pollResponseTimeoutMs: 500,
    lateResponseGraceMs: 0,
  });
  const dev2 = makeDevice({
    id: 'dev-2',
    name: 'Slave 2',
    slaveAddress: '2',
    autoPolling: true,
    fetchingInterval: 50,
    pollResponseTimeoutMs: 500,
    lateResponseGraceMs: 0,
  });
  const svc = createHarness([dev1, dev2]);

  const observedReqSequence = [];
  let fc06Attempted = false;
  broker.slaves.push({
    handleFrame(topic, buf, publishFn) {
      if (!topic.includes('/MODBUS/REQ/')) return;
      const slave = buf[0];
      const fc = buf[1];
      observedReqSequence.push({ slave, fc, ts: performance.now() });
      if (slave === 1 && fc === 6) {
        // Drop FC06 ACK (simulate ACK timeout), but apply value 300 in controller
        fc06Attempted = true;
        return;
      }
      if (slave === 1 && fc === 3) {
        // FC03 verification read-back returns 300
        setTimeout(() => {
          publishFn('SE-2026120105/MODBUS/RES/1/9600/8/0/1', buildFc03Response(1, [300]));
        }, 10);
        return;
      }
      if (slave === 2 && fc === 3) {
        setTimeout(() => {
          publishFn('SE-2026120105/MODBUS/RES/2/9600/8/0/1', buildFc03Response(2, [10, 20, 30, 40]));
        }, 10);
      }
    },
  });

  try {
    await svc.connect(() => broker.createClient());
    await waitFor(() => svc.getStatusSummary().brokerState === 'CONNECTED', 1500);
    svc.onDeviceUpserted(dev1);
    await waitFor(() => svc.isGatewaySubscriptionReady('SE-2026120105'), 1500);

    const writePromise = svc.writeRegister(dev1, 251, 300, true, {
      authorizeBeforeDispatch: async () => true,
    });

    // Wait until FC06 has been sent, then enable competing Slave 2 auto-polling + fire competing manual read
    await waitFor(() => fc06Attempted, 1000);
    svc.onDeviceUpserted(dev2);
    const competingManual = svc.readRegisters(dev2, 150, 4).catch((e) => e);

    const writeRes = await writePromise;
    await competingManual;

    assert.equal(writeRes.status, 'observed_after_ack_timeout');
    assert.equal(writeRes.observedValue, 300);

    // Find FC06 index and verify the VERY NEXT request on the bus was Slave 1 FC03 verification (not Slave 2!)
    const fc06Idx = observedReqSequence.findIndex((r) => r.slave === 1 && r.fc === 6);
    assert.ok(fc06Idx >= 0);
    assert.deepEqual(
      { slave: observedReqSequence[fc06Idx + 1]?.slave, fc: observedReqSequence[fc06Idx + 1]?.fc },
      { slave: 1, fc: 3 },
      'Scheduler verification reservation must prevent Slave 2 from stealing bus before FC03 read-back',
    );
  } finally {
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});

test('Phase C: 32 simulated slaves on 1 gateway maintain max 1 active transaction per bus', async () => {
  const broker = new MockMqttBroker();
  const devices = [];
  for (let i = 1; i <= 32; i++) {
    broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_32', slaveId: i, delayMs: 2 }));
    devices.push(
      makeDevice({
        id: `gw32-s${i}`,
        name: `Slave ${i}`,
        topicDeviceId: 'GW_32',
        macAddress: 'GW_32',
        slaveAddress: String(i),
        autoPolling: true,
        fetchingInterval: 100,
      }),
    );
  }
  const svc = createHarness(devices);
  svc.rateLimiter.msUntilNextToken = () => 0;

  try {
    await svc.connect(() => broker.createClient());
    await waitFor(() => svc.getStatusSummary().brokerState === 'CONNECTED', 1500);
    for (const d of devices) svc.onDeviceUpserted(d);
    await waitFor(() => svc.isGatewaySubscriptionReady('GW_32'), 1500);

    await waitFor(() => svc.getStatusSummary().metrics.pollsOk >= 32, 10000);
    const summary = svc.getStatusSummary();
    assert.equal(summary.metrics.maxObservedGlobalInFlight, 1, '1 bus must never exceed 1 concurrent tx');
  } finally {
    svc.disconnect();
    await svc.onModuleDestroy();
  }
});
