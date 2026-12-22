const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { selectNextDueDevice } = require('../dist/communication/bus-scheduler');

function makeDevice(id, slaveAddress, nextPollAtMs, autoPolling = true) {
  return {
    deviceId: id,
    topicDeviceId: 'SE-2026120105',
    physicalBusKey: 'SE-2026120105',
    slaveAddress,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    dataAddress: 150,
    registerCount: 100,
    fetchingIntervalMs: 5000,
    effectiveIntervalMs: 5000,
    autoPolling,
    isEnabled: true,
    nextPollAtMs,
    lastAttemptAtMs: null,
    lastSuccessAtMs: null,
    lastResponseAtMs: null,
    lastLatencyMs: null,
    averageRttMs: null,
    rttSamplesMs: [],
    p50RttMs: null,
    p95RttMs: null,
    p99RttMs: null,
    maxRttMs: null,
    consecutiveTimeouts: 0,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    totalRequests: 0,
    totalValidResponses: 0,
    totalHardTimeouts: 0,
    totalLateResponses: 0,
    totalCrcErrors: 0,
    backoffMultiplier: 1,
    currentRecoveryIntervalMs: null,
    nextRecoveryAtMs: null,
    lastErrorCode: null,
    effectiveTiming: {
      pollTimeoutMs: 6000,
      writeTimeoutMs: 5000,
      lateResponseGraceMs: 5000,
      postTimeoutGuardMs: 500,
    },
    availability: 'initializing',
    configGeneration: 1,
    pollPending: false,
    rangePollIntent: null,
  };
}

async function run() {
  const svc = Object.create(CommunicationService.prototype);
  svc.isTestEnv = true;
  svc.client = { connected: true };
  svc.loraTurnaroundMs = 0;
  svc.postTimeoutGuardMs = 500;
  svc.lateResponseGraceMs = 5000;
  svc.deviceStates = new Map();
  svc.busByDevice = new Map();
  svc.stateStore = {
    getDeviceSnapshot: () => ({ connectionStatus: 'Not Connected' }),
  };
  const repoRows = [
    { id: 'dev-1', autoPolling: true },
    { id: 'dev-2', autoPolling: true },
    { id: 'dev-3', autoPolling: true },
  ];
  svc.deviceRepo = {
    find: async () => repoRows,
    update: async () => ({}),
    save: async (rows) => rows,
  };
  svc.onDeviceUpserted = (dev) => {
    const st = svc.deviceStates.get(dev.id);
    if (st) {
      st.autoPolling = dev.autoPolling !== false;
    }
  };
  svc.realtimeService = {
    emitModbusLog: () => {},
  };
  svc.scheduleDispatch = () => {};
  svc.scheduleBusWakeup = () => {};
  svc.clearInFlightTimers = () => {};
  svc.logger = { warn: () => {}, log: () => {}, error: () => {} };

  const now = Date.now();
  const d1 = makeDevice('dev-1', 1, now + 1000, true);
  const d2 = makeDevice('dev-2', 2, now + 2000, true);
  const d3 = makeDevice('dev-3', 3, now + 3000, true);
  d3.availability = 'offline';
  d3.consecutiveTimeouts = 4;
  d3.lastErrorCode = 'HARD_TIMEOUT';

  svc.deviceStates.set(d1.deviceId, d1);
  svc.deviceStates.set(d2.deviceId, d2);
  svc.deviceStates.set(d3.deviceId, d3);

  const bus = {
    physicalBusKey: 'SE-2026120105',
    topicDeviceId: 'SE-2026120105',
    inFlight: null,
    readQueue: [],
    writeQueue: [],
    lastPolledDeviceId: null,
    guardUntilMs: 0,
    guardUntilMonoMs: 0,
    consecutiveTimeouts: 0,
    lastSeenMs: now,
    wakeupTimer: null,
    dispatchScheduled: false,
  };
  svc.busByDevice.set('SE-2026120105', bus);

  // 1. Test updateLoraGuard validation & reflection in getQueueDiagnostics
  const g1 = svc.updateLoraGuard(750);
  assert.equal(g1.loraTurnaroundMs, 750);
  assert.throws(() => svc.updateLoraGuard(99999), /between 0 and 5000/);
  const gMax = svc.updateLoraGuard(5000);
  assert.equal(gMax.loraTurnaroundMs, 5000);
  svc.updateLoraGuard(400);

  // 2. Test LoRa half-duplex guard applied after completed transaction
  const tx = {
    requestId: 'req-1',
    txSeq: 1,
    deviceId: 'dev-1',
    topicDeviceId: 'SE-2026120105',
    physicalBusKey: 'SE-2026120105',
    configGeneration: 1,
    connectionEpoch: 1,
    fc: 3,
    slaveId: 1,
    startAddr: 150,
    qtyOrVal: 100,
    expectedFrameLength: 205,
    createdAtMs: now,
    sentAtMs: now,
    sentMonoMs: performance.now() - 50,
    deadlineMs: now + 6000,
    deadlineMonoMs: performance.now() + 6000,
    settled: false,
    resolve: () => {},
    reject: () => {},
  };
  bus.inFlight = tx;
  svc.releaseInFlight(bus, tx, 'completed', 'test', { registers: [] });
  assert.equal(bus.inFlight, null);
  assert.ok(bus.guardUntilMonoMs > performance.now(), 'Expected LoRa turnaround guard to be active after completed tx');

  // 3. Test queue diagnostics ordering & offline reason
  const diag1 = svc.getQueueDiagnostics();
  assert.equal(diag1.loraTurnaroundMs, 400);
  assert.equal(diag1.devices.length, 3);
  assert.equal(diag1.devices[0].deviceId, 'dev-1');
  assert.equal(diag1.devices[0].queuePosition, 1);
  assert.equal(diag1.devices[1].queuePosition, 2);
  assert.equal(diag1.devices[2].queuePosition, 3);
  assert.match(diag1.devices[2].offlineReason, /HARD_TIMEOUT/);

  // 4. Test polling-selection: only_selected
  const diag2 = await svc.updatePollingSelection({
    mode: 'only_selected',
    deviceIds: ['dev-2'],
  });
  const byId2 = Object.fromEntries(diag2.devices.map((x) => [x.deviceId, x]));
  assert.equal(byId2['dev-1'].autoPolling, false);
  assert.equal(byId2['dev-2'].autoPolling, true);
  assert.equal(byId2['dev-3'].autoPolling, false);
  assert.equal(byId2['dev-2'].queuePosition, 1);
  assert.equal(byId2['dev-1'].queuePosition, null);

  // 5. Test pause_all & resume_all
  const diag3 = await svc.updatePollingSelection({ mode: 'pause_all' });
  assert.ok(diag3.devices.every((x) => x.autoPolling === false));

  const diag4 = await svc.updatePollingSelection({ mode: 'resume_all' });
  assert.ok(diag4.devices.every((x) => x.autoPolling === true));

  // 6. Test strict Slave 1 -> 2 -> 3 round-robin regardless of UUID sort order
  const rrDevices = [
    makeDevice('z-uuid-s1', 1, now - 100, true),
    makeDevice('m-uuid-s2', 2, now - 100, true),
    makeDevice('a-uuid-s3', 3, now - 100, true),
  ];
  const pick1 = selectNextDueDevice(rrDevices, now, null);
  assert.equal(pick1.slaveAddress, 1);
  const pick2 = selectNextDueDevice(rrDevices, now, pick1.deviceId);
  assert.equal(pick2.slaveAddress, 2);
  const pick3 = selectNextDueDevice(rrDevices, now, pick2.deviceId);
  assert.equal(pick3.slaveAddress, 3);
  const pick4 = selectNextDueDevice(rrDevices, now, pick3.deviceId);
  assert.equal(pick4.slaveAddress, 1);

  // 7. Test late Slave 2 FC03 recovery while Slave 1 is in-flight + unsolicited Slave 5 logging
  let appliedRead = null;
  svc.expiredTxLedgerByBus = new Map();
  svc.modbusLogs = [];
  svc.unsolicitedResponses = [];
  svc.logSeq = 0;
  svc.metrics = {
    lateRes: 0,
    pollsOk: 0,
    ambiguousLateResponses: 0,
    unmatchedRes: 0,
    unexpectedSlaveFrames: 0,
    unexpectedFunctionFrames: 0,
  };
  svc.stateStore = {
    getDeviceSnapshot: () => ({ connectionStatus: 'Not Connected' }),
    applyReadResponse: (arg) => {
      appliedRead = arg;
    },
    nextObservationSeq: () => 42,
  };
  svc.pushModbusLog = (e) => svc.modbusLogs.push({ id: ++svc.logSeq, ts: new Date().toISOString(), ...e });
  svc.formatHex = (b) => Buffer.from(b).toString('hex');

  const activeTx1 = {
    requestId: 'req-s1',
    txSeq: 2,
    deviceId: 'dev-1',
    topicDeviceId: 'SE-2026120105',
    physicalBusKey: 'SE-2026120105',
    configGeneration: 1,
    connectionEpoch: 1,
    fc: 3,
    slaveId: 1,
    startAddr: 150,
    qtyOrVal: 2,
    expectedFrameLength: 9,
    createdAtMs: now,
    sentAtMs: now,
    sentMonoMs: performance.now() - 20,
    deadlineMs: now + 6000,
    deadlineMonoMs: performance.now() + 6000,
    settled: false,
  };
  bus.inFlight = activeTx1;
  svc.expiredTxLedgerByBus.set('SE-2026120105', [
    {
      opId: 'req-s2-expired',
      deviceId: 'dev-2',
      slaveId: 2,
      fc: 3,
      startAddr: 150,
      qtyOrVal: 2,
      configGeneration: 1,
      expiresMonoMs: performance.now() + 5000,
    },
  ]);

  const s2Frame = Buffer.from([2, 3, 4, 0x00, 0xfa, 0x00, 0x64, 0x00, 0x00]);
  svc.processValidatedResponseFrame(
    'SE-2026120105/MODBUS/RES',
    s2Frame,
    s2Frame.length,
    'SE-2026120105',
    0,
    bus,
    { valid: true, slaveId: 2, functionCode: 3, registers: [250, 100] },
    performance.now(),
    2200,
  );
  assert.equal(bus.inFlight.slaveId, 1, 'Active Slave 1 in-flight must remain untouched');
  assert.ok(appliedRead && appliedRead.deviceId === 'dev-2', 'Late Slave 2 data must be recovered to dev-2');
  assert.deepEqual(appliedRead.values, [250, 100]);

  const s5Frame = Buffer.from([5, 3, 4, 0x00, 0x01, 0x00, 0x02, 0x00, 0x00]);
  svc.processValidatedResponseFrame(
    'SE-2026120105/MODBUS/RES',
    s5Frame,
    s5Frame.length,
    'SE-2026120105',
    0,
    bus,
    { valid: true, slaveId: 5, functionCode: 3, registers: [1, 2] },
    performance.now(),
    undefined,
  );
  const diag5 = svc.getQueueDiagnostics();
  assert.equal(diag5.unsolicitedResponses.length, 1);
  assert.equal(diag5.unsolicitedResponses[0].slaveId, 5);

  console.log('polling-queue-lora.test.cjs: ALL ASSERTIONS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
