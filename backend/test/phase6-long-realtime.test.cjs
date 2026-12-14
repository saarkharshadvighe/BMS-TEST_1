// Phase 6 Gate: Combined 60-Second Real-Time Stress Test
// Verifies 100 passive devices + MQTT polling + verified FC06 writes + DeviceStateStore + 25 WS viewers
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';

const RUN_LONG = process.env.RUN_LONG_STRESS === 'true';

require('reflect-metadata');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JwtService } = require('@nestjs/jwt');
const { CommunicationService } = require('../dist/communication/communication.service');
const { RealtimeService } = require('../dist/realtime/realtime.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function connectWsClient(port) {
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
    let deltaCount = 0;
    let snapshotCount = 0;
    const waiters = [];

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
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < off + maskLen + len) return;
        const payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
        buf = buf.subarray(off + maskLen + len);
        if (opcode === 0x01) {
          try {
            const msg = JSON.parse(payload.toString('utf8'));
            if (msg.type === 'device:delta') deltaCount++;
            if (msg.type === 'device:snapshot') snapshotCount++;
            for (let i = waiters.length - 1; i >= 0; i--) {
              if (waiters[i].pred(msg)) {
                const w = waiters.splice(i, 1)[0];
                clearTimeout(w.timer);
                w.res(msg);
              }
            }
          } catch {}
        } else if (opcode === 0x08) {
          socket.end();
          return;
        }
      }
    };

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const header = buf.subarray(0, idx).toString('utf8');
        buf = buf.subarray(idx + 4);
        if (!header.includes('101 Switching Protocols')) {
          reject(new Error('WS upgrade failed'));
          socket.destroy();
          return;
        }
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
          waitFor(pred, timeoutMs = 3000) {
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS waitFor timeout')), timeoutMs);
              waiters.push({ pred, res, timer });
            });
          },
          getStats: () => ({ deltaCount, snapshotCount }),
          close: () => socket.destroy(),
        });
      }
      parseFrames();
    });
    socket.on('error', (err) => { if (!upgraded) reject(err); });
  });
}

test('Phase 6 Gate Combined 60s Real-Time Stress (100 devices + 25 WS viewers + writes)', { skip: !RUN_LONG }, async () => {
  const broker = new MockMqttBroker();
  const deviceList = [];

  // 80 independent gateways + 5 shared 4-slave gateways = 100 devices
  for (let i = 0; i < 80; i++) {
    const tid = `GW_RT_${i}`;
    const offline = i % 20 === 19;
    const slave = new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: i % 10 === 0 ? 40 : 6, offline });
    slave.registers[150] = 100 + i;
    broker.addSlave(slave);
    deviceList.push({
      id: `rt-dev-${i}`,
      towerId: `t-${i % 5}`,
      organisationId: 'org-1',
      name: `RT-${i}`,
      topicDeviceId: tid,
      slaveAddress: '1',
      fetchingInterval: 1000,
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
    });
  }
  for (let g = 0; g < 5; g++) {
    const tid = `GW_RT_SHARED_${g}`;
    for (let s = 1; s <= 4; s++) {
      const idx = 80 + g * 4 + (s - 1);
      const slave = new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs: 8 });
      slave.registers[150] = 500 + idx;
      broker.addSlave(slave);
      deviceList.push({
        id: `rt-dev-${idx}`,
        towerId: `t-${idx % 5}`,
        organisationId: 'org-1',
        name: `RT-${idx}`,
        topicDeviceId: tid,
        slaveAddress: String(s),
        fetchingInterval: 1000,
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
      });
    }
  }

  const devices = new Map(deviceList.map((d) => [d.id, d]));
  let dbUpdates = 0;
  const settings = {
    id: 'settings-1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '',
    clientId: 'SAARK_P6_STRESS',
  };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    {
      find: async () => Array.from(devices.values()),
      findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
      update: async (id, patch) => {
        dbUpdates++;
        const d = devices.get(id);
        if (d) Object.assign(d, patch);
        return { affected: d ? 1 : 0 };
      },
    },
  );
  const jwtService = new JwtService({ secret: 'p6-stress-secret' });
  const userRepo = {
    findOne: async () => ({ id: 'u1', username: 'admin', email: 'a@o1', fullName: 'Admin', isEnabled: true, deletedAt: null }),
  };
  const devicesService = {
    findOne: async (_u, id) => devices.get(id),
    findAll: async (_u, towerId) => Array.from(devices.values()).filter((d) => !towerId || d.towerId === towerId),
  };
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  const viewers = [];
  let writesOk = 0;
  try {
    const token = jwtService.sign({
      sub: 'u1',
      username: 'admin',
      activeAssignment: { roleName: 'ORGANISATION_ADMIN', scopeType: 'ORGANISATION', scopeId: 'org-1' },
    });

    for (let v = 0; v < 25; v++) {
      const c = await connectWsClient(port);
      c.sendJson({ type: 'auth', token });
      await c.waitFor((m) => m.type === 'auth:ack');
      c.sendJson({ type: 'scope:subscribe', towerId: `t-${v % 5}` });
      await c.waitFor((m) => m.type === 'device:snapshot');
      viewers.push(c);
    }

    const reqsAtStart = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    const startMs = Date.now();
    let seq = 0;
    const writeTimer = setInterval(async () => {
      const idx = (seq++ * 7) % 80;
      if (idx % 20 === 19) return;
      try {
        await comm.writeRegister(devices.get(`rt-dev-${idx}`), 180, (seq % 2) + 1, true, { internalSystemReason: 'stress_test' });
        writesOk++;
      } catch {}
    }, 500);

    // Periodically mutate a slave register so deltas flow continuously
    const simTimer = setInterval(() => {
      for (const s of broker.slaves) {
        if (!s.offline) s.registers[155] = (s.registers[155] + 1) % 100;
      }
    }, 1000);

    await new Promise((r) => setTimeout(r, 60000));
    clearInterval(writeTimer);
    clearInterval(simTimer);

    const elapsedSec = (Date.now() - startMs) / 1000;
    const reqOut = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length - reqsAtStart;
    const summary = comm.getStatusSummary();
    const totalDeltas = viewers.reduce((acc, c) => acc + c.getStats().deltaCount, 0);

    console.log(
      `[Phase 6 Gate 60s Real-Time] reqOut=${reqOut} (${(reqOut / elapsedSec).toFixed(2)}/s), writesOk=${writesOk}, dbUpdates=${dbUpdates}, wsDeltas=${totalDeltas}, heapMb=${(process.memoryUsage().heapUsed / 1048576).toFixed(1)}`,
    );

    assert.ok(reqOut / elapsedSec <= 32, `Rate envelope exceeded: ${(reqOut / elapsedSec).toFixed(2)}/s`);
    assert.ok(writesOk >= 80, `Expected >=80 verified writes, got ${writesOk}`);
    assert.ok(totalDeltas >= 500, `Expected >=500 WS deltas delivered to 25 viewers, got ${totalDeltas}`);
    assert.ok(summary.metrics.maxObservedGlobalInFlight <= 10);
  } finally {
    for (const v of viewers) v.close();
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});
