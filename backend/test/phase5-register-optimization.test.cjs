// Phase 5: Intelligent Register Read/Write Latency Optimization, Coalescing & Stress Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';
process.env.POLL_JITTER_MAX_MS = '10';
process.env.POST_TIMEOUT_GUARD_MS = '30';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  classifyRegisterAddress,
  isActuatorOrModeRegister,
  canGroupContiguousReads,
  canCoalescePendingRead,
} = require('../dist/communication/register-read-planner');
const { CommunicationService } = require('../dist/communication/communication.service');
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
    clientId: 'SAARK_P5_TEST',
  };
  const brokerRepo = { find: async () => [settings], create: (x) => x, save: async (x) => x };
  const deviceRepo = {
    find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
    findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
    update: async (id, patch) => {
      const d = devices.get(id);
      if (d) Object.assign(d, patch);
      return { affected: d ? 1 : 0 };
    },
  };
  return { brokerRepo, deviceRepo, devices };
}

function makeDev(id, tid = 'WM_P5', slave = '1', autoPolling = false) {
  return {
    id,
    towerId: 't1',
    name: id,
    topicDeviceId: tid,
    slaveAddress: slave,
    fetchingInterval: 80,
    dataAddress: '150',
    registerCount: 10,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0),
    deletedAt: null,
  };
}

test('Phase 5 Planner: register classification, contiguous grouping bounds, and coalescing rules', () => {
  assert.equal(classifyRegisterAddress(156), 'fast_telemetry');
  assert.equal(classifyRegisterAddress(32), 'operational');
  assert.equal(classifyRegisterAddress(251), 'config');
  assert.equal(classifyRegisterAddress(339), 'system');

  assert.equal(isActuatorOrModeRegister(157), true); // RELAY_ON_OFF_CMD_1
  assert.equal(isActuatorOrModeRegister(255), true); // SET_RELAY_CONTROL_MODE_1
  assert.equal(isActuatorOrModeRegister(251), false); // SET_TANK_HEIGHT_1

  // Contiguous ranges within 100-reg limit merge cleanly
  assert.deepEqual(
    canGroupContiguousReads(
      { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 10 },
      { deviceId: 'd1', configGeneration: 1, startAddr: 160, qty: 10 },
    ),
    { startAddr: 150, qty: 20 },
  );
  // Non-contiguous gap, cross-device, or >100 regs rejected
  assert.equal(
    canGroupContiguousReads(
      { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 10 },
      { deviceId: 'd1', configGeneration: 1, startAddr: 170, qty: 10 },
    ),
    null,
  );
  assert.equal(
    canGroupContiguousReads(
      { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 60 },
      { deviceId: 'd1', configGeneration: 1, startAddr: 210, qty: 50 },
    ),
    null,
  );
  assert.equal(
    canGroupContiguousReads(
      { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 10 },
      { deviceId: 'd2', configGeneration: 1, startAddr: 160, qty: 10 },
    ),
    null,
  );

  // Coalescing rejects pre-write reads for post-write requests
  assert.equal(
    canCoalescePendingRead(
      {
        fc: 3, deviceId: 'd1', physicalBusKey: 'b1', slaveId: 1,
        startAddr: 150, qtyOrVal: 20, configGeneration: 1, connectionEpoch: 1,
        createdAtMs: 1000, settled: false,
      },
      {
        deviceId: 'd1', physicalBusKey: 'b1', slaveAddress: 1,
        startAddr: 152, qty: 5, configGeneration: 1, connectionEpoch: 1,
        createdAtMs: 1050, lastWriteAtMs: 1020,
      },
    ),
    false,
  );
});

test('Phase 5 Coalescing & Actuator Verification: 2 overlapping reads send 1 REQ; FC06 verifies target address', async () => {
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_COAL', slaveId: 1, delayMs: 25 }));
  slave.registers[150] = 10;
  slave.registers[152] = 22;
  slave.registers[153] = 33;

  const dev = makeDev('d-coal', 'WM_COAL', '1', false);
  const { brokerRepo, deviceRepo } = makeRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 20));

  const pWide = comm.readRegisters(dev, 150, 10, { purpose: 'auto_poll' });
  const pNarrow = comm.readRegisters(dev, 152, 2, { purpose: 'manual_read' });

  const [rWide, rNarrow] = await Promise.all([pWide, pNarrow]);
  assert.equal(rWide[0], 10);
  assert.deepEqual(rNarrow, [22, 33]);
  assert.equal(slave.reqCount, 1, 'Duplicate compatible read coalesced into 1 physical FC03');
  assert.equal(comm.getStatusSummary().metrics.latency.coalescedReads, 1);

  // Mandatory actuator verification on RELAY_ON_OFF_CMD_1 (157) AND non-actuator config (251) even when verifyReadBack=false
  const reqsBeforeWrite = slave.reqCount;
  const wRes = await comm.writeRegister(dev, 157, 1, false, { internalSystemReason: 'phase5_test' });
  assert.equal(wRes.status, 'verified');
  assert.equal(slave.reqCount - reqsBeforeWrite, 2, 'Actuator FC06 + targeted FC03 verification = 2 requests');

  const reqsBeforeCfg = slave.reqCount;
  const cfgRes = await comm.writeRegister(dev, 251, 350, false, { internalSystemReason: 'phase5_test' });
  assert.equal(cfgRes.status, 'verified');
  assert.equal(slave.reqCount - reqsBeforeCfg, 2, 'Non-actuator config FC06 + mandatory FC03 verification = 2 requests');

  // Partial overlap coalescing must be rejected
  assert.equal(
    canCoalescePendingRead(
      {
        fc: 3, deviceId: 'd-coal', physicalBusKey: 'b1', slaveId: 1,
        startAddr: 150, qtyOrVal: 10, configGeneration: 1, connectionEpoch: 1,
        createdAtMs: 1000, txSeq: 10, settled: false,
      },
      {
        deviceId: 'd-coal', physicalBusKey: 'b1', slaveAddress: 1,
        startAddr: 155, qty: 10, configGeneration: 1, connectionEpoch: 1,
        createdAtMs: 1000, lastWriteAtMs: 0, lastWriteSeq: 0,
      },
    ),
    false,
    'Partial overlap (155..164 vs 150..159) must not coalesce',
  );
  comm.disconnect();
});

test('Phase 5 Token-Aware Wakeup & P50/P95/P99 Latency Benchmark (100 devices @ 30 RPS)', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  for (let i = 0; i < 100; i++) {
    const tid = `WM_P5_${i.toString().padStart(3, '0')}`;
    const sl = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: 5 }));
    sl.registers[150] = i + 1;
    devs.push(makeDev(`p5-${i}`, tid, '1', true));
  }
  const { brokerRepo, deviceRepo } = makeRepos(devs);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  const t0 = performance.now();
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 1200));
  const elapsedSec = (performance.now() - t0) / 1000;
  const summary = comm.getStatusSummary();
  comm.disconnect();

  // Token-aware wakeup should keep rateLimited attempts near 0 instead of Phase 4's 478 busy-spin attempts!
  assert.ok(summary.metrics.rateLimited <= 15, `Token-aware wakeup eliminated busy-spin (rateLimited=${summary.metrics.rateLimited})`);
  assert.ok(summary.metrics.reqOut <= 55, `Sustained rate stayed within 30 RPS + 10 burst envelope (reqOut=${summary.metrics.reqOut})`);
  assert.ok(summary.metrics.latency.fc03.count >= 25);
  console.log(
    `[Phase 5 100-Device 1.2s Stress] elapsed=${elapsedSec.toFixed(2)}s, reqOut=${summary.metrics.reqOut}, rateLimited=${summary.metrics.rateLimited}, wakeups=${summary.metrics.latency.schedulerWakeups}, fc03P50=${summary.metrics.latency.fc03.p50Ms}ms, fc03P95=${summary.metrics.latency.fc03.p95Ms}ms, mergeP50=${summary.metrics.latency.stateMerge.p50Ms}ms`,
  );
});
