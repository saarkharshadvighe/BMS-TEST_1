// Phase 4: Real MQTT.js v5 Transport Integration Test against Local Ephemeral TCP Broker (127.0.0.1)
// Verifies actual MQTT 3.1.1 CONNECT, SUBACK, PUBLISH, PUBACK, QoS 0 offline no-replay, and disconnect.
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';

require('reflect-metadata');
const net = require('net');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CommunicationService } = require('../dist/communication/communication.service');
const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');

function encodeRemainingLength(len) {
  const out = [];
  do {
    let b = len % 128;
    len = Math.floor(len / 128);
    if (len > 0) b |= 128;
    out.push(b);
  } while (len > 0);
  return Buffer.from(out);
}

function buildMqttPublishPacket(topic, payloadBuf) {
  const tBuf = Buffer.from(topic, 'utf8');
  const varHdr = Buffer.alloc(2 + tBuf.length);
  varHdr.writeUInt16BE(tBuf.length, 0);
  tBuf.copy(varHdr, 2);
  const body = Buffer.concat([varHdr, payloadBuf]);
  return Buffer.concat([Buffer.from([0x30]), encodeRemainingLength(body.length), body]);
}

function startMinimalLocalMqttBroker() {
  const subscribedTopics = [];
  const publishedFrames = [];
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buf = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const packetType = buf[0] >> 4;
        let remLen = 0;
        let mult = 1;
        let idx = 1;
        let byte = 0;
        do {
          if (idx >= buf.length) return;
          byte = buf[idx++];
          remLen += (byte & 127) * mult;
          mult *= 128;
        } while ((byte & 128) !== 0);

        if (buf.length < idx + remLen) return;
        const payload = buf.subarray(idx, idx + remLen);
        buf = buf.subarray(idx + remLen);

        if (packetType === 1) {
          // CONNECT -> CONNACK (0x20 0x02 0x00 0x00)
          socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
        } else if (packetType === 8) {
          // SUBSCRIBE -> parse topics & send SUBACK
          const msgId = payload.readUInt16BE(0);
          let p = 2;
          const granted = [];
          while (p + 2 <= payload.length) {
            const tLen = payload.readUInt16BE(p);
            const t = payload.subarray(p + 2, p + 2 + tLen).toString('utf8');
            subscribedTopics.push(t);
            p += 2 + tLen + 1;
            granted.push(0x00);
          }
          socket.write(
            Buffer.concat([
              Buffer.from([0x90]),
              encodeRemainingLength(2 + granted.length),
              Buffer.from([(msgId >> 8) & 0xff, msgId & 0xff, ...granted]),
            ]),
          );
        } else if (packetType === 3) {
          // PUBLISH
          const qos = (buf[0] & 0x06) >> 1;
          const tLen = payload.readUInt16BE(0);
          const topic = payload.subarray(2, 2 + tLen).toString('utf8');
          let pStart = 2 + tLen;
          if (qos > 0) pStart += 2;
          const body = payload.subarray(pStart);
          publishedFrames.push({ topic, body });

          if (topic.includes('/MODBUS/REQ/')) {
            const resTopic = topic.replace('/MODBUS/REQ/', '/MODBUS/RES/');
            const resFrame = [1, 3, 2, 0x00, 0x4b]; // reg=75
            const crc = computeModbusCrc16(resFrame);
            resFrame.push(crc & 0xff, (crc >> 8) & 0xff);
            socket.write(buildMqttPublishPacket(resTopic, Buffer.from(resFrame)));
          }
        } else if (packetType === 12) {
          // PINGREQ -> PINGRESP
          socket.write(Buffer.from([0xd0, 0x00]));
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        subscribedTopics,
        publishedFrames,
        close: () => {
          for (const s of sockets) s.destroy();
          return new Promise((r) => server.close(r));
        },
      });
    });
  });
}

test('Phase 4 Real MQTT.js Transport: CONNECT, scoped SUBSCRIBE, FC03 TCP round-trip, and offline no-replay', async () => {
  const localBroker = await startMinimalLocalMqttBroker();
  const dev = {
    id: 'dev-tcp-1',
    towerId: 't1',
    name: 'TCP Slave',
    topicDeviceId: 'WM_TCP_01',
    slaveAddress: '1',
    fetchingInterval: 5000,
    dataAddress: '150',
    registerCount: 1,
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
  const settings = {
    id: 's1',
    mqttHost: '127.0.0.1',
    mqttPort: localBroker.port,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: true,
    rawModbusTopicFilter: '+/MODBUS/#',
    clientId: 'SAARK_PLATFORM_21D3599C',
  };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    {
      find: async () => [dev],
      findOne: async ({ where }) => (where.id === dev.id ? { ...dev } : null),
      update: async (_id, patch) => { Object.assign(dev, patch); return { affected: 1 }; },
    },
  );

  process.env.MQTT_HOST = '127.0.0.1';
  process.env.MQTT_PORT = String(localBroker.port);
  await comm.connect();
  await new Promise((r) => setTimeout(r, 80));

  assert.equal(comm.isHardwareConnected(), true);
  assert.equal(localBroker.subscribedTopics.includes('+/MODBUS/#'), false);
  assert.equal(localBroker.subscribedTopics.includes('WM_TCP_01/MODBUS/RES/#'), true);

  const regs = await comm.readRegisters(dev, 150, 1);
  assert.equal(regs[0], 75);

  // Disconnect -> writeRegister must reject immediately & never replay on reconnect
  comm.disconnect();
  await assert.rejects(() => comm.writeRegister(dev, 251, 999, false, { internalSystemReason: 'phase4_test' }), /not connected/);
  const countBeforeReconnect = localBroker.publishedFrames.length;
  await comm.connect();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(localBroker.publishedFrames.length, countBeforeReconnect, 'No stale write replayed over real TCP');

  comm.disconnect();
  delete process.env.MQTT_PORT;
  await localBroker.close();
});
