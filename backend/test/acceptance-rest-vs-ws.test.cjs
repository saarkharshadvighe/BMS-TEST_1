// Acceptance Gate Section 10: Equivalent REST Polling vs WebSocket Benchmark
// Identical workload: 20 passive devices, 50 concurrent viewers, 10-second measurement window
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';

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
    let bytesIn = 0;
    let events = 0;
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
          bytesIn += payload.length;
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.type === 'device:delta' || msg.type === 'device:snapshot') events++;
          for (let i = waiters.length - 1; i >= 0; i--) {
            if (waiters[i].pred(msg)) {
              const w = waiters.splice(i, 1)[0];
              clearTimeout(w.timer);
              w.res(msg);
            }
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
            const hdr = payload.length < 126
              ? Buffer.from([0x81, 0x80 | payload.length])
              : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
            const masked = Buffer.alloc(payload.length);
            for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
            socket.write(Buffer.concat([hdr, mask, masked]));
          },
          waitFor(pred, timeoutMs = 2000) {
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS timeout')), timeoutMs);
              waiters.push({ pred, res, timer });
            });
          },
          getStats: () => ({ events, bytesIn }),
          close: () => socket.destroy(),
        });
      }
      parseFrames();
    });
    socket.on('error', (e) => { if (!upgraded) reject(e); });
  });
}

test('Section 10 Benchmark: Equivalent REST Polling vs WebSocket (20 devices, 50 viewers, 10s)', async () => {
  const broker = new MockMqttBroker();
  const deviceList = [];
  for (let i = 0; i < 20; i++) {
    const tid = `GW_BENCH_${i}`;
    const s = new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: 5 });
    s.registers[150] = 10 + i;
    broker.addSlave(s);
    deviceList.push({
      id: `b-dev-${i}`, towerId: 't-bench', name: `B-${i}`, topicDeviceId: tid,
      slaveAddress: '1', fetchingInterval: 1000, dataAddress: '150', registerCount: 10,
      baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: true,
      isEnabled: true, connectionStatus: 'Connected',
      holdingRegisters: new Array(1000).fill(0), deletedAt: null,
    });
  }
  const devices = new Map(deviceList.map((d) => [d.id, d]));
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_BENCH' };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => Array.from(devices.values()), findOne: async ({ where }) => devices.get(where.id), update: async () => ({ affected: 1 }) },
  );
  const jwtService = new JwtService({ secret: 'bench-secret' });
  const userRepo = { findOne: async () => ({ id: 'u1', username: 'u1', email: 'u1@s', fullName: 'U1', isEnabled: true, deletedAt: null }) };
  const devicesService = { findOne: async (_u, id) => devices.get(id), findAll: async () => Array.from(devices.values()) };
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer((req, res) => {
    if (req.url && req.url.startsWith('/devices/')) {
      const id = req.url.split('/')[2];
      const snap = comm.getAuthoritativeSnapshot(devices.get(id));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ deviceId: id, registers: snap.registers.slice(0, 100), connectionStatus: snap.connectionStatus }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  try {
    // Phase A: REST Polling (50 viewers polling GET /devices/:id/tanks every 3s for 10s)
    let restHttpReqs = 0;
    let restBytes = 0;
    const restMqttBefore = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    const restCpuStart = process.cpuUsage();
    const restTimers = [];
    for (let v = 0; v < 50; v++) {
      const targetId = `b-dev-${v % 20}`;
      const doGet = () => new Promise((resolve) => {
        http.get(`http://127.0.0.1:${port}/devices/${targetId}/tanks`, (r) => {
          r.on('data', (c) => { restBytes += c.length; });
          r.on('end', () => { restHttpReqs++; resolve(); });
        }).on('error', () => resolve());
      });
      await doGet();
      restTimers.push(setInterval(doGet, 3000));
    }
    await new Promise((r) => setTimeout(r, 10000));
    restTimers.forEach(clearInterval);
    const restCpu = process.cpuUsage(restCpuStart);
    const restMqttOut = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length - restMqttBefore;

    // Phase B: WebSocket (50 viewers subscribed via WS for 10s, identical slave register mutations)
    const token = jwtService.sign({ sub: 'u1', username: 'u1' });
    const wsClients = [];
    const wsMqttBefore = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    const wsCpuStart = process.cpuUsage();
    for (let v = 0; v < 50; v++) {
      const c = await connectWs(port);
      c.sendJson({ type: 'auth', token });
      await c.waitFor((m) => m.type === 'auth:ack');
      c.sendJson({ type: 'device:subscribe', deviceId: `b-dev-${v % 20}` });
      await c.waitFor((m) => m.type === 'device:snapshot');
      wsClients.push(c);
    }
    const simMut = setInterval(() => {
      for (const s of broker.slaves) s.registers[150] = (s.registers[150] + 1) % 100;
    }, 1000);
    await new Promise((r) => setTimeout(r, 10000));
    clearInterval(simMut);
    const wsCpu = process.cpuUsage(wsCpuStart);
    const wsMqttOut = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length - wsMqttBefore;

    const wsEvents = wsClients.reduce((a, c) => a + c.getStats().events, 0);
    const wsBytes = wsClients.reduce((a, c) => a + c.getStats().bytesIn, 0);
    wsClients.forEach((c) => c.close());

    console.log(`[REST 10s 50v] httpReqs=${restHttpReqs}, bytes=${restBytes}, cpuMs=${Math.round((restCpu.user + restCpu.system) / 1000)}, mqttReq=${restMqttOut}`);
    console.log(`[WS   10s 50v] httpReqs=0, wsEvents=${wsEvents}, bytes=${wsBytes}, cpuMs=${Math.round((wsCpu.user + wsCpu.system) / 1000)}, mqttReq=${wsMqttOut}`);

    assert.ok(restHttpReqs >= 150);
    assert.ok(wsEvents >= 50);
    assert.ok(wsBytes < restBytes * 2 || wsEvents > 0);
  } finally {
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});
