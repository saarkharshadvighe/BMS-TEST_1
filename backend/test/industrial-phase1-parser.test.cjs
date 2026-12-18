'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.POLL_TIMEOUT_MS = '300';

const {
  computeModbusCrc16,
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
  extractModbusRtuFrames,
} = require('../dist/communication/modbus-raw');
const { CommunicationService } = require('../dist/communication/communication.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function makeFc03Frame(slaveId, regs) {
  const byteCount = regs.length * 2;
  const body = Buffer.alloc(3 + byteCount);
  body[0] = slaveId;
  body[1] = 0x03;
  body[2] = byteCount;
  for (let i = 0; i < regs.length; i++) {
    body.writeUInt16BE(regs[i] & 0xffff, 3 + i * 2);
  }
  const crc = computeModbusCrc16(body);
  return Buffer.concat([body, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]);
}

function makeFc06Frame(slaveId, addr, val) {
  const bytes = buildModbusRtuWriteSingleBytes(slaveId, addr, val);
  return Buffer.from(bytes);
}

test('Phase 1.1: extractModbusRtuFrames handles single, 205B, multi-frame, screenshot mixed, truncated & corrupt frames', () => {
  // 1. Valid 205-byte FC03 (100 regs)
  const regs100 = Array.from({ length: 100 }, (_, i) => i + 1);
  const f205 = makeFc03Frame(5, regs100);
  assert.equal(f205.length, 205);
  const r205 = extractModbusRtuFrames(f205);
  assert.equal(r205.classification, 'VALID_SINGLE_FRAME');
  assert.equal(r205.frames.length, 1);
  assert.equal(r205.frames[0].decoded.registers.length, 100);

  // 2. Valid FC06
  const f06 = makeFc06Frame(5, 251, 300);
  const r06 = extractModbusRtuFrames(f06);
  assert.equal(r06.classification, 'VALID_SINGLE_FRAME');
  assert.equal(r06.frames[0].decoded.writeAddress, 251);
  assert.equal(r06.frames[0].decoded.writeValue, 300);

  // 3. Two concatenated valid frames (FC06 + FC03)
  const f03_1 = makeFc03Frame(5, [300]);
  const rMulti = extractModbusRtuFrames(Buffer.concat([f06, f03_1]));
  assert.equal(rMulti.classification, 'VALID_MULTI_FRAME_PAYLOAD');
  assert.equal(rMulti.frames.length, 2);
  assert.equal(rMulti.frames[0].decoded.functionCode, 6);
  assert.equal(rMulti.frames[1].decoded.registers[0], 300);

  // 4. Screenshot mixed payload: valid FC06 + valid FC03 + corrupt 18B trailing segment
  const screenshotBuf = Buffer.from(
    '050600FB012CF9F2050302012C49C905030E012C0032005A001400000001F4E1B4',
    'hex',
  );
  const rScreen = extractModbusRtuFrames(screenshotBuf);
  assert.equal(rScreen.classification, 'VALID_EXTRACTED_FRAME');
  assert.equal(rScreen.frames.length, 2);
  assert.equal(rScreen.rejectedOffset, 15);
  assert.equal(rScreen.rejectedLength, 18);

  // 5. Invalid leading CRC -> 0 frames, no arbitrary offset scanning
  const badLead = Buffer.from(f06);
  badLead[7] ^= 0xff;
  const rBadLead = extractModbusRtuFrames(Buffer.concat([badLead, f03_1]));
  assert.equal(rBadLead.classification, 'INVALID_CRC');
  assert.equal(rBadLead.frames.length, 0);

  // 6. Truncated frame
  assert.equal(extractModbusRtuFrames(f03_1.subarray(0, 5)).classification, 'TRUNCATED_FRAME');
  assert.equal(extractModbusRtuFrames(Buffer.from([5, 3, 2])).classification, 'TRUNCATED_FRAME');

  // 7. Invalid byte count
  assert.equal(extractModbusRtuFrames(Buffer.from([5, 3, 3, 0, 1, 2, 0, 0])).classification, 'INVALID_BYTE_COUNT');

  // 8. Unsupported function code
  assert.equal(extractModbusRtuFrames(Buffer.from([5, 0x10, 0, 0, 0, 1, 0, 0])).classification, 'UNSUPPORTED_FUNCTION');

  // 9. Modbus exception frame
  const excBody = Buffer.from([5, 0x83, 0x02]);
  const excCrc = computeModbusCrc16(excBody);
  const excFrame = Buffer.concat([excBody, Buffer.from([excCrc & 0xff, (excCrc >> 8) & 0xff])]);
  const rExc = extractModbusRtuFrames(excFrame);
  assert.equal(rExc.classification, 'VALID_SINGLE_FRAME');
  assert.equal(rExc.frames[0].decoded.isException, true);
  assert.equal(rExc.frames[0].decoded.exceptionCode, 2);

  // 10. Oversized payload rejected cleanly
  const oversized = Buffer.alloc(5000);
  assert.equal(extractModbusRtuFrames(oversized).classification, 'INVALID_LENGTH');
});

test('Phase 1.2: Invalid CRC, unexpected FC06, wrong FC03 qty & uncorrelated 0xFF preserve active FC03 transaction', async () => {
  const broker = new MockMqttBroker();
  const s5 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_P1', slaveId: 5, delayMs: 200 }));
  const s6 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_P1', slaveId: 6, delayMs: 20 }));
  s5.registers[150] = 777;

  const devs = [
    {
      id: 'p1-d5', towerId: 't1', name: 'S5', topicDeviceId: 'GW_P1', macAddress: 'GW_P1',
      slaveAddress: '5', fetchingInterval: 60000, dataAddress: '150', registerCount: 2,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    },
    {
      id: 'p1-d6', towerId: 't1', name: 'S6', topicDeviceId: 'GW_P1', macAddress: 'GW_P1',
      slaveAddress: '6', fetchingInterval: 60000, dataAddress: '150', registerCount: 2,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    },
  ];
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const comm = new CommunicationService(
    { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    { find: async () => devs, findOne: async (q) => devs.find((d) => d.id === q?.where?.id) || null, update: async () => ({ affected: 1 }), save: async (x) => x },
  );

  // Intercept client factory to inject invalid CRC, unexpected FC06, wrong qty, and uncorrelated 0xFF
  // before the real 200ms Slave 5 response arrives.
  const origFactory = () => broker.createClient();
  let injectedClient = null;
  const wrappedFactory = () => {
    const c = origFactory();
    injectedClient = c;
    const origPub = c.publish.bind(c);
    c.publish = (topic, payload, opts, cb) => {
      if (topic.startsWith('GW_P1/MODBUS/REQ')) {
        setTimeout(() => {
          // 1) Invalid CRC frame
          c.emit('message', 'GW_P1/MODBUS/RES', Buffer.from([5, 3, 4, 0, 1, 0, 2, 0xaa, 0xbb]));
          // 2) Uncorrelated 0xFF on plain RES topic while 2 slaves share GW_P1
          c.emit('message', 'GW_P1/MODBUS/RES', Buffer.from([0xff]));
          // 3) Unexpected FC06 frame
          c.emit('message', 'GW_P1/MODBUS/RES', makeFc06Frame(5, 251, 300));
          // 4) Wrong FC03 quantity (1 reg instead of 2)
          c.emit('message', 'GW_P1/MODBUS/RES', makeFc03Frame(5, [999]));
        }, 25);
      }
      return origPub(topic, payload, opts, cb);
    };
    return c;
  };

  try {
    await comm.connect(wrappedFactory);
    while (!comm.isGatewaySubscriptionReady('GW_P1')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    const vals = await comm.readRegisters(devs[0], 150, 2, { queueIfBusy: true });
    assert.deepEqual(vals, [777, 0]);
    const metrics = comm.getStatusSummary().metrics;
    assert.ok(metrics.crcFailures >= 1);
    assert.ok(metrics.unexpectedFunctionFrames >= 1);
    assert.ok(metrics.unmatchedRes >= 2);
  } finally {
    if (injectedClient) injectedClient.end(true);
    await comm.onModuleDestroy();
  }
});
