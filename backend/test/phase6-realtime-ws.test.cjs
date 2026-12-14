// Phase 6: Real-Time Multi-User Dashboard & Authorized WebSocket Distribution Tests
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

// Minimal RFC 6455 client for deterministic Node testing without external ws package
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
    const messages = [];
    const waiters = [];
    let closedCode = null;
    const closeWaiters = [];

    const dispatchMsg = (msg) => {
      for (let i = 0; i < waiters.length; i++) {
        if (waiters[i].pred(msg)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.res(msg);
          return;
        }
      }
      messages.push(msg);
    };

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
            dispatchMsg(JSON.parse(payload.toString('utf8')));
          } catch {}
        } else if (opcode === 0x08) {
          closedCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
          while (closeWaiters.length) closeWaiters.shift()(closedCode);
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
          reject(new Error(`WS upgrade failed: ${header}`));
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
          waitFor(pred, timeoutMs = 2000) {
            const idxMatch = messages.findIndex(pred);
            if (idxMatch !== -1) return Promise.resolve(messages.splice(idxMatch, 1)[0]);
            return new Promise((res, rej) => {
              const timer = setTimeout(() => {
                const pos = waiters.findIndex((w) => w.res === res);
                if (pos !== -1) waiters.splice(pos, 1);
                rej(new Error('WS waitFor timeout'));
              }, timeoutMs);
              waiters.push({ pred, res, timer });
            });
          },
          waitClose(timeoutMs = 2000) {
            if (closedCode !== null) return Promise.resolve(closedCode);
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS close timeout')), timeoutMs);
              closeWaiters.push((code) => {
                clearTimeout(t);
                res(code);
              });
            });
          },
          close() {
            socket.destroy();
          },
        });
      }
      parseFrames();
    });

    socket.on('error', (err) => {
      if (!upgraded) reject(err);
    });
  });
}

function makeTestHarness() {
  const devices = new Map([
    [
      'dev-org1',
      {
        id: 'dev-org1',
        towerId: 't-org1',
        name: 'Org1 Tank Controller',
        topicDeviceId: 'WM_P6_1',
        slaveAddress: '1',
        fetchingInterval: 15000,
        dataAddress: '150',
        registerCount: 10,
        baudrate: 9600,
        dataBits: 8,
        parity: 0,
        stopBits: 1,
        autoPolling: false,
        isEnabled: true,
        connectionStatus: 'Not Connected',
        holdingRegisters: new Array(1000).fill(0),
        deletedAt: null,
        organisationId: 'org-1',
      },
    ],
    [
      'dev-org2',
      {
        id: 'dev-org2',
        towerId: 't-org2',
        name: 'Org2 Tank Controller',
        topicDeviceId: 'WM_P6_2',
        slaveAddress: '1',
        fetchingInterval: 15000,
        dataAddress: '150',
        registerCount: 10,
        baudrate: 9600,
        dataBits: 8,
        parity: 0,
        stopBits: 1,
        autoPolling: false,
        isEnabled: true,
        connectionStatus: 'Not Connected',
        holdingRegisters: new Array(1000).fill(0),
        deletedAt: null,
        organisationId: 'org-2',
      },
    ],
  ]);

  const settings = {
    id: 'settings-1',
    mqttHost: '127.0.0.1',
    mqttPort: 1884,
    keepAliveSeconds: 60,
    rootTopic: '',
    wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false,
    rawModbusTopicFilter: '',
    clientId: 'SAARK_P6_TEST',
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

  const users = new Map([
    ['u-org1', { id: 'u-org1', username: 'org1admin', email: 'a@org1', fullName: 'Org1 Admin', isEnabled: true, orgId: 'org-1', deletedAt: null }],
    ['u-disabled', { id: 'u-disabled', username: 'disabled', email: 'd@org1', fullName: 'Disabled', isEnabled: false, orgId: 'org-1', deletedAt: null }],
  ]);

  const userRepo = {
    findOne: async ({ where }) => users.get(where.id) || null,
  };

  const devicesService = {
    async findOne(user, id) {
      const d = devices.get(id);
      if (!d) throw new Error('Not found');
      const uOrg = user?.activeAssignment?.scopeId;
      if (user?.activeAssignment?.roleName !== 'SUPER_ADMIN' && d.organisationId !== uOrg) {
        throw new Error('Forbidden');
      }
      return d;
    },
    async findAll(user, towerId) {
      const uOrg = user?.activeAssignment?.scopeId;
      return Array.from(devices.values()).filter((d) => {
        if (towerId && d.towerId !== towerId) return false;
        if (user?.activeAssignment?.roleName !== 'SUPER_ADMIN' && d.organisationId !== uOrg) return false;
        return true;
      });
    },
  };

  const jwtService = new JwtService({ secret: 'test-phase6-secret' });
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);
  return { comm, realtime, jwtService, devices };
}

test('Phase 6 WebSocket: JWT auth, ScopeHelper org isolation, snapshot (0 MQTT), coalesced delta, and resync', async () => {
  const broker = new MockMqttBroker();
  const slave1 = new PassiveModbusSlave({ topicDeviceId: 'WM_P6_1', slaveId: 1, delayMs: 5 });
  slave1.registers[150] = 42;
  slave1.registers[151] = 88;
  broker.addSlave(slave1);

  const { comm, realtime, jwtService, devices } = makeTestHarness();
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  try {
    // 1. Invalid token & disabled user rejected
    const badClient = await connectWsClient(port);
    badClient.sendJson({ type: 'auth', token: 'invalid.jwt.token' });
    const badCode = await badClient.waitClose();
    assert.equal(badCode, 4001);

    const disabledToken = jwtService.sign({ sub: 'u-disabled', username: 'disabled' });
    const disabledClient = await connectWsClient(port);
    disabledClient.sendJson({ type: 'auth', token: disabledToken });
    const disCode = await disabledClient.waitClose();
    assert.equal(disCode, 4001);

    // 2. Valid Org1 user authenticates
    const org1Token = jwtService.sign({
      sub: 'u-org1',
      username: 'org1admin',
      activeAssignment: { roleName: 'ORGANISATION_ADMIN', scopeType: 'ORGANISATION', scopeId: 'org-1' },
    });
    const client = await connectWsClient(port);
    client.sendJson({ type: 'auth', token: org1Token });
    const ack = await client.waitFor((m) => m.type === 'auth:ack');
    assert.equal(ack.userId, 'u-org1');

    // 3. Cross-org subscribe rejected
    client.sendJson({ type: 'device:subscribe', deviceId: 'dev-org2' });
    const subErr = await client.waitFor((m) => m.type === 'subscription:error' && m.deviceId === 'dev-org2');
    assert.equal(subErr.deviceId, 'dev-org2');

    // 4. Authorized subscribe receives initial snapshot with 0 MQTT publishes
    const reqsBeforeSub = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    client.sendJson({ type: 'device:subscribe', deviceId: 'dev-org1' });
    const snap = await client.waitFor((m) => m.type === 'device:snapshot' && m.deviceId === 'dev-org1');
    assert.equal(snap.deviceId, 'dev-org1');
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length, reqsBeforeSub, 'Subscribe must generate zero MQTT publishes');

    // 5. Server FC03 read triggers coalesced device:delta
    await comm.readRegisters(devices.get('dev-org1'), 150, 5);
    const delta = await client.waitFor((m) => m.type === 'device:delta' && m.deviceId === 'dev-org1');
    assert.equal(delta.changedRegisters['150'], 42);
    assert.equal(delta.changedRegisters['151'], 88);
    assert.ok(delta.stateRevision >= 1);

    // 6. Explicit resync returns latest snapshot
    client.sendJson({ type: 'device:resync', deviceId: 'dev-org1' });
    const resyncSnap = await client.waitFor((m) => m.type === 'device:snapshot' && m.stateRevision === delta.stateRevision);
    assert.equal(resyncSnap.registerValues[150], 42);

    // 7. Unsubscribe stops further deltas, scope:subscribe re-subscribes tower devices
    client.sendJson({ type: 'device:unsubscribe', deviceId: 'dev-org1' });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(realtime.getMetrics().activeDeviceRooms, 0);

    client.sendJson({ type: 'scope:subscribe', towerId: 't-org1' });
    const scopeSnap = await client.waitFor((m) => m.type === 'device:snapshot' && m.deviceId === 'dev-org1');
    assert.equal(scopeSnap.registerValues[150], 42);

    client.close();
  } finally {
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});

test('Phase 6 Multi-User Broadcast: 100 authorized viewers receive FC06 verified delta with 0 viewer MQTT publishes', async () => {
  const broker = new MockMqttBroker();
  const slave1 = new PassiveModbusSlave({ topicDeviceId: 'WM_P6_1', slaveId: 1, delayMs: 5 });
  broker.addSlave(slave1);

  const { comm, realtime, jwtService, devices } = makeTestHarness();
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  const viewers = [];
  try {
    const token = jwtService.sign({
      sub: 'u-org1',
      username: 'org1admin',
      activeAssignment: { roleName: 'ORGANISATION_ADMIN', scopeType: 'ORGANISATION', scopeId: 'org-1' },
    });

    for (let i = 0; i < 100; i++) {
      const c = await connectWsClient(port);
      c.sendJson({ type: 'auth', token });
      await c.waitFor((m) => m.type === 'auth:ack');
      c.sendJson({ type: 'device:subscribe', deviceId: 'dev-org1' });
      await c.waitFor((m) => m.type === 'device:snapshot');
      viewers.push(c);
    }

    const reqsBefore = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length;
    assert.equal(reqsBefore, 0, '100 viewer subscriptions generated 0 MQTT requests');

    // Single authorized write (FC06 + mandatory FC03 read-back verification)
    await comm.writeRegister(devices.get('dev-org1'), 180, 1, true, { internalSystemReason: 'phase6_test' });

    const deltas = await Promise.all(
      viewers.map((c) => c.waitFor((m) => m.type === 'device:delta' && m.changedRegisters?.['180'] === 1, 3000)),
    );
    assert.equal(deltas.length, 100);
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/')).length, 2, 'Only 1 FC06 + 1 FC03 verify published for all 100 viewers');
  } finally {
    for (const v of viewers) v.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((res) => server.close(res));
  }
});
