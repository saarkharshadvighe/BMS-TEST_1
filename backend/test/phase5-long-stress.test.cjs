// Phase 5 Gate: Long-Duration (>=60s when RUN_LONG_STRESS=true) Rate-Limited Stress Test
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';
process.env.MAX_GLOBAL_INFLIGHT = '25';
process.env.POLL_TIMEOUT_MS = '120';
process.env.WRITE_TIMEOUT_MS = '150';
process.env.POST_TIMEOUT_GUARD_MS = '40';
process.env.POLL_JITTER_MAX_MS = '50';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

const DURATION_MS = process.env.RUN_LONG_STRESS === 'true' ? 60500 : 1200;

test(`Phase 5 Stress (${Math.round(DURATION_MS / 1000)}s): 100 devices (independent + multi-slave + slow/offline) + verified writes @ 30 RPS`, async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  const devicesMap = new Map();

  // 80 independent gateways + 5 shared gateways with 4 slaves each = 100 devices
  for (let i = 0; i < 80; i++) {
    const tid = `WM_STRESS_IND_${i.toString().padStart(3, '0')}`;
    const offline = i >= 75; // 5 offline
    const delayMs = i >= 70 && i < 75 ? 45 : 5; // 5 slow
    broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs, offline }));
    const d = {
      id: `ind-${i}`,
      towerId: 't1',
      name: tid,
      topicDeviceId: tid,
      slaveAddress: '1',
      fetchingInterval: 500,
      dataAddress: '150',
      registerCount: 10,
      baudrate: 9600,
      dataBits: 8,
      parity: 0,
      stopBits: 1,
      autoPolling: true,
      isEnabled: true,
      connectionStatus: 'Not Connected',
      holdingRegisters: new Array(1000).fill(0),
      deletedAt: null,
    };
    devs.push(d);
    devicesMap.set(d.id, d);
  }

  for (let g = 0; g < 5; g++) {
    const tid = `WM_STRESS_SHARED_${g}`;
    for (let s = 1; s <= 4; s++) {
      const offline = g === 4 && s === 4; // 1 offline slave sharing bus with 3 healthy slaves
      broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs: 5, offline }));
      const d = {
        id: `sh-${g}-${s}`,
        towerId: 't1',
        name: `${tid}-${s}`,
        topicDeviceId: tid,
        slaveAddress: String(s),
        fetchingInterval: 600,
        dataAddress: '150',
        registerCount: 10,
        baudrate: 9600,
        dataBits: 8,
        parity: 0,
        stopBits: 1,
        autoPolling: true,
        isEnabled: true,
        connectionStatus: 'Not Connected',
        holdingRegisters: new Array(1000).fill(0),
        deletedAt: null,
      };
      devs.push(d);
      devicesMap.set(d.id, d);
    }
  }

  const settings = {
    id: 's1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_STRESS',
  };
  let dbUpdates = 0;
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    {
      find: async () => Array.from(devicesMap.values()),
      findOne: async ({ where }) => ({ ...devicesMap.get(where.id) }),
      update: async (id, patch) => {
        dbUpdates += 1;
        Object.assign(devicesMap.get(id), patch);
        return { affected: 1 };
      },
    },
  );

  process.env.MQTT_HOST = '127.0.0.1';
  const t0 = performance.now();
  await comm.connect(() => broker.createClient());

  let writesDone = 0;
  const writeTimer = setInterval(() => {
    const target = devs[writesDone % 10];
    writesDone += 1;
    void comm.writeRegister(target, 251, 300 + (writesDone % 50), true, { internalSystemReason: 'stress_test' }).catch(() => {});
  }, 400);

  await new Promise((r) => setTimeout(r, DURATION_MS));
  clearInterval(writeTimer);
  const elapsedSec = (performance.now() - t0) / 1000;
  const summary = comm.getStatusSummary();
  comm.disconnect();

  const maxAllowedReqs = 10 + 30 * elapsedSec + 15; // burst + sustained + small timer tolerance
  assert.ok(
    summary.metrics.reqOut <= maxAllowedReqs,
    `reqOut (${summary.metrics.reqOut}) exceeded token-bucket envelope (${maxAllowedReqs.toFixed(1)})`,
  );
  assert.ok(summary.metrics.maxObservedGlobalInFlight <= 25);
  assert.ok(summary.metrics.pollsOk > 0);
  console.log(
    `[Phase 5 Gate Stress ${elapsedSec.toFixed(1)}s] reqOut=${summary.metrics.reqOut} (${(summary.metrics.reqOut / elapsedSec).toFixed(2)}/s), pollsOk=${summary.metrics.pollsOk}, timeouts=${summary.metrics.pollsTimeout}, writesOk=${summary.metrics.writesOk}, rateLimited=${summary.metrics.rateLimited}, dbUpdates=${dbUpdates}, maxGlobalInFlight=${summary.metrics.maxObservedGlobalInFlight}, fc03P50=${summary.metrics.latency.fc03.p50Ms}ms, fc03P95=${summary.metrics.latency.fc03.p95Ms}ms`,
  );
});
