// Phase 7: Final System Validation, Observability, Reliability & Production Readiness Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';

require('reflect-metadata');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JwtService } = require('@nestjs/jwt');
const { CommunicationService } = require('../dist/communication/communication.service');
const { RealtimeService } = require('../dist/realtime/realtime.service');
const { RealtimeController } = require('../dist/realtime/realtime.controller');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function connectWs(port) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(
        [
          'GET /realtime HTTP/1.1',
          `Host: 127.0.0.1:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '\r\n',
        ].join('\r\n'),
      );
    });
    let upgraded = false;
    let buf = Buffer.alloc(0);
    const waiters = [];
    const messages = [];
    const parseFrames = () => {
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < off + maskLen + len) return;
        const payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
        buf = buf.subarray(off + maskLen + len);
        if (opcode === 0x01) {
          const msg = JSON.parse(payload.toString('utf8'));
          const idx = waiters.findIndex((w) => w.pred(msg));
          if (idx !== -1) {
            const w = waiters.splice(idx, 1)[0];
            clearTimeout(w.timer);
            w.res(msg);
          } else {
            messages.push(msg);
          }
        }
      }
    };
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        buf = buf.subarray(idx + 4);
        upgraded = true;
        resolve({
          sendJson(obj) {
            const payload = Buffer.from(JSON.stringify(obj), 'utf8');
            const mask = crypto.randomBytes(4);
            const hdr =
              payload.length < 126
                ? Buffer.from([0x81, 0x80 | payload.length])
                : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
            const masked = Buffer.alloc(payload.length);
            for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
            socket.write(Buffer.concat([hdr, mask, masked]));
          },
          waitFor(pred, timeoutMs = 2000) {
            const i = messages.findIndex(pred);
            if (i !== -1) return Promise.resolve(messages.splice(i, 1)[0]);
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS timeout')), timeoutMs);
              waiters.push({ pred, res, timer });
            });
          },
          close: () => socket.destroy(),
        });
      }
      parseFrames();
    });
    socket.on('error', (e) => { if (!upgraded) reject(e); });
  });
}

test('Phase 7 Observability & Health Endpoint: tracks WS metrics, rate limiter, latency, persistence & process stats', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_P7', slaveId: 1, delayMs: 5 });
  slave.registers[150] = 77;
  broker.addSlave(slave);

  const dev = {
    id: 'dev-p7',
    towerId: 't-p7',
    name: 'P7 Tank',
    topicDeviceId: 'WM_P7',
    slaveAddress: '1',
    fetchingInterval: 15000,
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
  const settings = {
    id: 's1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '',
    clientId: 'SAARK_P7_TEST',
  };

  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => ({ ...dev }), update: async () => ({ affected: 1 }) },
  );
  const jwtService = new JwtService({ secret: 'p7-secret' });
  const userRepo = { findOne: async () => ({ id: 'u1', username: 'sa', email: 's@a', fullName: 'SA', isEnabled: true, deletedAt: null }) };
  const devicesService = { findOne: async () => dev, findAll: async () => [dev] };
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);
  const controller = new RealtimeController(realtime, comm);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  try {
    // 1. Trigger auth rejection metric
    const bad = await connectWs(port);
    bad.sendJson({ type: 'auth', token: 'bad' });
    await new Promise((r) => setTimeout(r, 40));
    bad.close();

    // 2. Valid client subscribes + triggers snapshot + FC03 delta
    const token = jwtService.sign({ sub: 'u1', username: 'sa' });
    const client = await connectWs(port);
    client.sendJson({ type: 'auth', token });
    await client.waitFor((m) => m.type === 'auth:ack');
    client.sendJson({ type: 'device:subscribe', deviceId: 'dev-p7' });
    await client.waitFor((m) => m.type === 'device:snapshot');

    await comm.readRegisters(dev, 150, 5);
    await client.waitFor((m) => m.type === 'device:delta');

    const health = controller.getHealth();
    assert.equal(health.status, 'ok');
    assert.ok(health.communication.metrics.rateLimiter);
    assert.ok(health.communication.metrics.latency);
    assert.equal(health.realtime.connectedClients, 1);
    assert.equal(health.realtime.activeDeviceRooms, 1);
    assert.equal(health.realtime.snapshotsSent, 1);
    assert.equal(health.realtime.deltasSent, 1);
    assert.equal(health.realtime.authRejections, 1);
    assert.ok(health.process.pid > 0);
    assert.ok(health.process.heapUsedMb > 0);

    client.close();
  } finally {
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});

test('Phase 7 Security Guard: rejects production broker host network.saark.in in test mode', async () => {
  const settings = {
    id: 's1',
    mqttHost: 'network.saark.in',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '',
    clientId: 'SAARK_PROD_GUARD',
  };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => [], findOne: async () => null, update: async () => ({ affected: 0 }) },
  );
  process.env.MQTT_HOST = 'network.saark.in';
  await assert.rejects(
    () => comm.connect(() => { throw new Error('Must not invoke MQTT factory for prod broker'); }),
    /Blocked production\/external MQTT broker/i,
  );
  process.env.MQTT_HOST = '127.0.0.1';
});
