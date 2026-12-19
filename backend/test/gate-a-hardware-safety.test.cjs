// GATE A: Mandatory Hardware Safety, Diagnostic Bus Ownership, Offline Fabrication & Mixed Workload Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { buildModbusRtuReadBytes, buildModbusRtuWriteSingleBytes, computeModbusCrc16 } = require('../dist/communication/modbus-raw');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeComm(initialDevices = [], settingsOverrides = {}) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  const settings = {
    id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60,
    rootTopic: '', wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GATE_A',
    ...settingsOverrides,
  };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    {
      find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
      findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
      update: async (id, patch) => {
        const d = devices.get(id);
        if (d) Object.assign(d, patch);
        return { affected: d ? 1 : 0 };
      },
    },
  );
  return { comm, devices };
}

function makeDev(id, tid = 'WM_GA', slave = '1', autoPolling = false) {
  return {
    id, towerId: 't1', name: id, topicDeviceId: tid, slaveAddress: slave,
    fetchingInterval: 100, dataAddress: '150', registerCount: 10,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
    autoPolling, isEnabled: true, connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0), deletedAt: null,
  };
}

const AUTH_TEST = { internalSystemReason: 'gate_a_test_fixture' };

test('Gate A Matrix Cases A-F: FC06 ACK + FC03 read-back decision matrix & metrics', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_GA1', slaveId: 1, delayMs: 5 });
  broker.addSlave(slave);
  const dev = makeDev('ga-1', 'WM_GA1', '1', false);
  const { comm } = makeComm([dev]);

  // Speed up timeouts for deterministic matrix testing
  comm.readTimeoutMs = 120;
  comm.writeTimeoutMs = 120;

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));

  try {
    // Case A: Valid FC06 ACK + matching FC03
    const resA = await comm.writeRegister(dev, 157, 1, true, AUTH_TEST);
    assert.equal(resA.status, 'verified');
    assert.equal(resA.acknowledged, true);
    assert.equal(resA.verified, true);
    assert.equal(resA.executionUncertain, false);
    assert.equal(resA.observedValue, 1);
    assert.equal(comm.getStatusSummary().metrics.writesOk, 1);

    // Case B: Valid FC06 ACK + mismatching FC03 (hardware refuses change, no blind FC06 retry)
    const origHandle = slave.handleFrame.bind(slave);
    let mode = 'normal';
    let fc06Count = 0;
    slave.handleFrame = (topic, buf, pub) => {
      if (!topic.includes('/REQ/')) return;
      if (buf[1] === 6) {
        fc06Count++;
        if (mode === 'ack_only_no_mutate') { pub(topic.replace('/REQ/', '/RES/'), buf); return; }
        if (mode === 'drop_ack_but_mutate') { slave.registers[251] = (buf[4] << 8) | buf[5]; return; }
        if (mode === 'drop_ack_no_mutate' || mode === 'drop_all') return;
      }
      if (buf[1] === 3 && (mode === 'drop_fc03' || mode === 'drop_all')) return;
      origHandle(topic, buf, pub);
    };

    mode = 'ack_only_no_mutate';
    fc06Count = 0;
    const resB = await comm.writeRegister(dev, 251, 555, true, AUTH_TEST);
    assert.equal(fc06Count, 1, 'No blind FC06 retry');
    assert.equal(resB.status, 'mismatch');
    assert.equal(resB.acknowledged, true);
    assert.equal(resB.verified, false);
    assert.equal(resB.executionUncertain, true);
    assert.equal(resB.observedValue, 0);
    assert.equal(comm.getStatusSummary().metrics.writesOk, 1, 'writesOk must NOT increment on mismatch');
    assert.equal(comm.getStatusSummary().metrics.writesMismatch, 1);

    // Case C: Valid FC06 ACK + FC03 timeout
    mode = 'drop_fc03';
    const resC = await comm.writeRegister(dev, 251, 777, true, AUTH_TEST);
    assert.equal(resC.status, 'unverified_timeout');
    assert.equal(resC.acknowledged, true);
    assert.equal(resC.verified, false);
    assert.equal(resC.executionUncertain, true);
    assert.equal(resC.observedValue, null);
    assert.equal(comm.getStatusSummary().metrics.writesUnverifiedTimeout, 1);

    // Case D: FC06 ACK timeout + matching FC03
    mode = 'drop_ack_but_mutate';
    const resD = await comm.writeRegister(dev, 251, 333, true, AUTH_TEST);
    assert.equal(resD.status, 'observed_after_ack_timeout');
    assert.equal(resD.acknowledged, false);
    assert.equal(resD.verified, false);
    assert.equal(resD.executionUncertain, true);
    assert.equal(resD.observedValue, 333);
    assert.equal(comm.getStatusSummary().metrics.writesObservedAfterAckTimeout, 1);

    // Case E: FC06 ACK timeout + mismatching FC03
    mode = 'drop_ack_no_mutate';
    const resE = await comm.writeRegister(dev, 251, 444, true, AUTH_TEST);
    assert.equal(resE.status, 'mismatch_after_ack_timeout');
    assert.equal(resE.acknowledged, false);
    assert.equal(resE.verified, false);
    assert.equal(resE.observedValue, 333);

    // Case F: FC06 ACK timeout + FC03 timeout
    mode = 'drop_all';
    const resF = await comm.writeRegister(dev, 251, 888, true, AUTH_TEST);
    assert.equal(resF.status, 'unknown');
    assert.equal(resF.acknowledged, false);
    assert.equal(resF.verified, false);
    assert.equal(resF.executionUncertain, true);
    assert.equal(resF.observedValue, null);
    assert.equal(comm.getStatusSummary().metrics.writesOk, 1, 'writesOk remained 1 across all failure cases');
  } finally {
    await comm.disconnect();
  }
});

test('Gate A Frame Validation, Disconnect Safety & No Stale Replay', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_GA2', slaveId: 1, delayMs: 10 });
  broker.addSlave(slave);
  const dev = makeDev('ga-2', 'WM_GA2', '1', false);
  const { comm } = makeComm([dev]);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));

  try {
    // Reject write when disconnected before publish
    await comm.disconnect();
    await assert.rejects(() => comm.writeRegister(dev, 157, 1, true, AUTH_TEST), /not connected/i);

    await comm.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 30));

    // Invalid FC06 echoed address/value & bad CRC ignored until real ACK arrives
    const wp = comm.writeRegister(dev, 157, 1, true, AUTH_TEST);
    await new Promise((r) => setTimeout(r, 2));
    const wrongAddr = buildModbusRtuWriteSingleBytes(1, 999, 1);
    const wrongVal = buildModbusRtuWriteSingleBytes(1, 157, 0);
    broker.dispatchPublish('WM_GA2/MODBUS/RES/1/9600/8/0/1', wrongAddr);
    broker.dispatchPublish('WM_GA2/MODBUS/RES/1/9600/8/0/1', wrongVal);
    broker.dispatchPublish('WM_GA2/MODBUS/RES/1/9600/8/0/1', Buffer.from([1, 6, 0, 157, 0, 1, 0, 0])); // bad CRC
    const res = await wp;
    assert.equal(res.status, 'verified');

    // Disconnect after publish does NOT replay stale write on reconnect
    const reqsBefore = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    const pDrop = comm.writeRegister(dev, 157, 0, true, AUTH_TEST);
    await new Promise((r) => setTimeout(r, 2));
    await comm.disconnect();
    const dropRes = await pDrop;
    assert.equal(dropRes.verified, false);
    assert.equal(dropRes.executionUncertain, true);

    await comm.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 50));
    const reqsAfter = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    assert.equal(reqsAfter, reqsBefore + 1, 'No stale FC06 replay after reconnect');
  } finally {
    await comm.disconnect();
  }
});

test('Gate A Diagnostic Safety (A-02 & A-03): retains blocked, bus overlap prevented, managed FC03/FC06 enforced', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_DIAG', slaveId: 1, delayMs: 25 });
  slave.registers[150] = 77;
  let overlapDetected = false;
  let active = 0;
  const orig = slave.handleFrame.bind(slave);
  slave.handleFrame = (topic, buf, pub) => {
    if (topic.includes('/REQ/')) {
      active++;
      if (active > 1) overlapDetected = true;
      setTimeout(() => { active--; }, 10);
    }
    orig(topic, buf, pub);
  };
  broker.addSlave(slave);

  const dev = makeDev('ga-diag', 'WM_DIAG', '1', true);
  const { comm } = makeComm([dev]);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));

  try {
    // 1. Retained hardware command rejected
    const fc03Hex = Array.from(buildModbusRtuReadBytes(1, 3, 150, 5)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: fc03Hex, format: 'hex', retain: true }),
      /Retained MQTT messages are forbidden/i,
    );

    // 2. Unsupported FC (FC05) rejected
    const fc05 = [1, 5, 0, 1, 255, 0];
    const crc = computeModbusCrc16(fc05);
    const fc05Hex = [...fc05, crc & 0xff, (crc >> 8) & 0xff].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: fc05Hex, format: 'hex', retain: false }),
      /Unsupported Modbus FC05/i,
    );

    // 3. Unowned/unregistered gateway REQ rejected
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_UNKNOWN/MODBUS/REQ/1/9600/8/0/1', payload: fc03Hex, format: 'hex', retain: false }),
      /Untracked or disabled target/i,
    );

    // 3b. Serial mismatch, topic slave mismatch & out-of-bounds register rejected
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/19200/8/0/1', payload: fc03Hex, format: 'hex', retain: false }),
      /serial settings do not match/i,
    );
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/2/9600/8/0/1', payload: fc03Hex, format: 'hex', retain: false }),
      /Topic slave ID does not match/i,
    );
    const oobHex = Array.from(buildModbusRtuReadBytes(1, 3, 998, 5)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: oobHex, format: 'hex', retain: false }),
      /exceeds 1000-register bounds/i,
    );

    // 4. Managed FC03 and FC06 diagnostics during active auto-polling never overlap on RS485 bus
    const dRead = await comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: fc03Hex, format: 'hex', retain: false });
    assert.equal(dRead.managed, true);
    assert.equal(dRead.registers[0], 77);

    const fc06Hex = Array.from(buildModbusRtuWriteSingleBytes(1, 251, 300)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    await assert.rejects(
      () => comm.publishMqttCommand({ topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: fc06Hex, format: 'hex', retain: false }),
      /Explicit command authorization context is required/i,
    );
    comm.dataSource = {
      getRepository: (ent) => {
        const name = ent?.name || '';
        if (name === 'User') {
          return {
            findOne: async () => ({
              id: 'u-sa', isEnabled: true, deletedAt: null,
              assignments: [{ id: 'a-sa', role: 'super_admin', isEnabled: true, deletedAt: null }],
            }),
          };
        }
        if (name === 'Device') return { findOne: async () => dev };
        if (name === 'Tower') return { findOne: async () => ({ id: dev.towerId, societyId: 'soc-diag' }) };
        if (name === 'Society') return { findOne: async () => ({ id: 'soc-diag', organisationId: 'org-diag', distributorId: 'dist-diag' }) };
        return { findOne: async () => null };
      },
    };
    const superAdminUser = { userId: 'u-sa', workspace: { portal: 'platform_admin', assignmentId: 'a-sa' } };
    const dWrite = await comm.publishMqttCommand(
      { topic: 'WM_DIAG/MODBUS/REQ/1/9600/8/0/1', payload: fc06Hex, format: 'hex', retain: false },
      superAdminUser,
    );
    assert.equal(dWrite.managed, true);
    assert.equal(dWrite.writeResult.verified, true);
    assert.equal(overlapDetected, false, 'RS485 single-flight must never overlap during concurrent diagnostic + auto-poll');
  } finally {
    await comm.disconnect();
  }
});

test('Gate A Offline Behavior (A-04) & Simulation Isolation in DevicesService', async () => {
  const dev = makeDev('ga-off', 'WM_OFF', '1', false);
  let simFlag = false;
  let hwConnFlag = false;
  const registers = [...dev.holdingRegisters];
  const mockComm = {
    isHardwareConnected: () => hwConnFlag,
    getStatusSummary: () => ({ simulationMode: simFlag, hardwareConnected: hwConnFlag }),
    getAuthoritativeSnapshot: () => ({ registers: [...registers] }),
    applyLocalRegisterPatch: (_d, patches) => {
      for (const [k, v] of Object.entries(patches)) registers[Number(k)] = v;
    },
    flushDeviceState: async () => {},
  };
  const svc = new DevicesService(
    { findOne: async () => ({ ...dev, holdingRegisters: registers }), update: async () => ({ affected: 1 }) },
    { findOne: async () => ({ id: 't1', societyId: 's1' }) },
    { findOne: async () => ({ id: 's1', organisationId: 'o1', distributorId: 'd1' }) },
    { findOne: async () => null },
    { findOne: async () => null },
    {},
    { log: async () => {} },
    mockComm,
  );
  const superUser = { userId: 'u1', username: 'sa', activeAssignment: { role: 'super_admin' }, workspace: { role: 'super_admin', portal: 'platform_admin' } };
  const crossOrgUser = { userId: 'u2', username: 'other', activeAssignment: { role: 'organisation_admin', organisationId: 'other-org' } };

  // Unauthorized cross-org command rejected before any MQTT/register write
  await assert.rejects(
    () => svc.updateRegisterValue(crossOrgUser, 'ga-off', 251, 200),
    /Access denied/i,
  );

  // Unverified register 157 (RELAY_ON_OFF_CMD_1 unassigned in DATA.h) blocked by GA-P0-04 allowlist
  await assert.rejects(
    () => svc.updateRegisterValue(superUser, 'ga-off', 157, 1),
    /unverified|read-only/i,
  );
  assert.equal(registers[158], 0, 'RELAY_ON_OFF_STATUS_1 must NOT be fabricated');
  assert.equal(registers[32], 0, 'RL_1 must NOT be fabricated');

  // Offline local config edit allowed cleanly as saved_local_config
  const cfgRes = await svc.updateRegisterValue(superUser, 'ga-off', 251, 200);
  assert.equal(cfgRes.hwWriteStatus, 'saved_local_config');
  assert.equal(registers[251], 200);

  // Simulation mode explicitly tags simulated commands
  simFlag = true;
  const simRes = await svc.updateRegisterValue(superUser, 'ga-off', 251, 250);
  assert.equal(simRes.hwWriteStatus, 'simulated');

  // Simulation mode with MQTT connected MUST NOT call writeRegister or overwrite observed registers
  let writeCalledInSim = false;
  hwConnFlag = true;
  mockComm.writeRegister = async () => { writeCalledInSim = true; };
  const simConnRes = await svc.updateRegisterValue(superUser, 'ga-off', 251, 260);
  assert.equal(simConnRes.hwWriteStatus, 'simulated');
  assert.equal(writeCalledInSim, false, 'Simulation must NEVER transmit real hardware commands even when MQTT is connected');
  assert.equal(registers[251], 200, 'Simulation must NEVER overwrite authoritative DeviceStateStore registers');
});

test('Gate A Queue Pre-Dispatch Authorization Cancellation: revoked access cancels queued write with 0 MQTT publishes', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_AUTHQ', slaveId: 1, delayMs: 25 });
  broker.addSlave(slave);
  const dev = makeDev('ga-authq', 'WM_AUTHQ', '1', false);
  const { comm } = makeComm([dev]);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));

  try {
    let stillAuthorized = true;
    // Occupy bus with an FC03 read, then queue FC06, then revoke authorization before FC06 dispatches
    const pRead = comm.readRegisters(dev, 150, 5);
    const pWrite = comm.writeRegister(dev, 157, 1, true, {
      authorizeBeforeDispatch: () => stillAuthorized,
    });
    stillAuthorized = false;

    await pRead;
    await assert.rejects(() => pWrite, /authorization revoked/i);
    const fc06Published = broker.publishedMessages.filter(
      (m) => m.topic.includes('/REQ/') && m.buf[1] === 6,
    );
    assert.equal(fc06Published.length, 0, 'Revoked queued write must publish 0 FC06 frames');
  } finally {
    await comm.disconnect();
  }
});
