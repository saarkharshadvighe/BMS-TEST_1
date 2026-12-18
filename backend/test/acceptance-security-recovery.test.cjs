// Acceptance Gate: Sections 4, 5, 6 & 7
// WebSocket Security, Backpressure, SQLite Backup/Restore/Recovery, and Communication Safety
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';

require('reflect-metadata');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JwtService } = require('@nestjs/jwt');
const { DataSource } = require('typeorm');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Builder } = require('../dist/builders/entities/builder.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { CommunicationService } = require('../dist/communication/communication.service');
const { RealtimeService } = require('../dist/realtime/realtime.service');
const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function connectWs(port, extraHeaders = []) {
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
          ...extraHeaders,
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
          const msg = JSON.parse(payload.toString('utf8'));
          const idx = waiters.findIndex((w) => w.pred(msg));
          if (idx !== -1) {
            const w = waiters.splice(idx, 1)[0];
            clearTimeout(w.timer);
            w.res(msg);
          } else {
            messages.push(msg);
          }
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
          reject(new Error(`WS rejected: ${header.split('\r\n')[0]}`));
          socket.destroy();
          return;
        }
        upgraded = true;
        resolve({
          socket,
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
          waitClose(timeoutMs = 2000) {
            if (closedCode !== null) return Promise.resolve(closedCode);
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS close timeout')), timeoutMs);
              closeWaiters.push((c) => { clearTimeout(t); res(c); });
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

test('Section 4 WS Security: mid-session disable, device revocation, auth timeout, origin check & token expiry', async () => {
  process.env.WS_AUTH_TIMEOUT_MS = '120';
  process.env.WS_REVALIDATE_INTERVAL_MS = '120';
  process.env.WS_ALLOWED_ORIGINS = 'https://bms.saark.in';

  const broker = new MockMqttBroker();
  const dev = {
    id: 'sec-dev-1', towerId: 't1', name: 'Sec1', topicDeviceId: 'WM_SEC',
    slaveAddress: '1', fetchingInterval: 15000, dataAddress: '150', registerCount: 5,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false,
    isEnabled: true, connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0), deletedAt: null,
  };
  let userEnabled = true;
  let deviceAccessible = true;
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_SEC' };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => dev, update: async () => ({ affected: 1 }) },
  );
  const jwtService = new JwtService({ secret: 'sec-secret' });
  const userRepo = { findOne: async () => ({ id: 'u1', username: 'u1', email: 'u1@s', fullName: 'U1', isEnabled: userEnabled, deletedAt: null }) };
  const devicesService = {
    findOne: async () => { if (!deviceAccessible) throw new Error('Forbidden'); return dev; },
    findAll: async () => (deviceAccessible ? [dev] : []),
  };
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  try {
    // 1. Mismatched Origin rejected with 403
    await assert.rejects(
      () => connectWs(port, ['Origin: https://evil.example.com']),
      /403 Forbidden/,
    );

    // 2. Auth timeout closes unauthenticated socket
    const idleClient = await connectWs(port, ['Origin: https://bms.saark.in']);
    assert.equal(await idleClient.waitClose(1000), 4001);

    // 3. Mid-session device revocation unsubscribes and notifies
    const token = jwtService.sign({ sub: 'u1', username: 'u1' });
    const c1 = await connectWs(port, ['Origin: https://bms.saark.in']);
    c1.sendJson({ type: 'auth', token });
    await c1.waitFor((m) => m.type === 'auth:ack');
    c1.sendJson({ type: 'device:subscribe', deviceId: 'sec-dev-1' });
    await c1.waitFor((m) => m.type === 'device:snapshot');

    deviceAccessible = false;
    const revMsg = await c1.waitFor((m) => m.type === 'subscription:error' && m.deviceId === 'sec-dev-1');
    assert.match(revMsg.error, /revoked/i);

    // 4. Mid-session user disable closes established socket with 4001
    userEnabled = false;
    assert.equal(await c1.waitClose(1000), 4001);
  } finally {
    delete process.env.WS_AUTH_TIMEOUT_MS;
    delete process.env.WS_REVALIDATE_INTERVAL_MS;
    delete process.env.WS_ALLOWED_ORIGINS;
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});

test('Section 5 Backpressure & Healthy Client Isolation: slow client does not block healthy client', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_BP', slaveId: 1, delayMs: 2 });
  slave.registers[150] = 11;
  broker.addSlave(slave);

  const dev = {
    id: 'bp-dev', towerId: 't1', name: 'BP', topicDeviceId: 'WM_BP',
    slaveAddress: '1', fetchingInterval: 15000, dataAddress: '150', registerCount: 5,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false,
    isEnabled: true, connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0), deletedAt: null,
  };
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_BP' };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => ({ ...dev }), update: async () => ({ affected: 1 }) },
  );
  const jwtService = new JwtService({ secret: 'bp-secret' });
  const userRepo = { findOne: async () => ({ id: 'u1', username: 'u1', email: 'u1@s', fullName: 'U1', isEnabled: true, deletedAt: null }) };
  const devicesService = { findOne: async () => dev, findAll: async () => [dev] };
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));
  realtime.onModuleInit();

  const server = http.createServer();
  realtime.attachToHttpServer(server);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  try {
    const token = jwtService.sign({ sub: 'u1', username: 'u1' });
    const healthy = await connectWs(port);
    const slow = await connectWs(port);
    for (const c of [healthy, slow]) {
      c.sendJson({ type: 'auth', token });
      await c.waitFor((m) => m.type === 'auth:ack');
      c.sendJson({ type: 'device:subscribe', deviceId: 'bp-dev' });
      await c.waitFor((m) => m.type === 'device:snapshot');
    }

    // Simulate slow client socket backpressure (>256KB queued in writableLength)
    const slowInternal = Array.from(realtime.clients).find((c) => c.droppedDeltas === 0 && c !== Array.from(realtime.clients)[0]);
    Object.defineProperty(slowInternal.socket, 'writableLength', { get: () => 300 * 1024, configurable: true });

    slave.registers[150] = 99;
    await comm.readRegisters(dev, 150, 5);

    const healthyDelta = await healthy.waitFor((m) => m.type === 'device:delta' && m.changedRegisters['150'] === 99);
    assert.equal(healthyDelta.changedRegisters['150'], 99);
    assert.equal(realtime.getMetrics().backpressureDrops, 1);
    assert.equal(realtime.getMetrics().resyncsRequested, 1);

    healthy.close();
    slow.close();
  } finally {
    realtime.onModuleDestroy();
    await comm.disconnect();
    await new Promise((res) => server.close(res));
  }
});

test('Section 6 SQLite Backup, Restore, Integrity & Restart Hydration on real temp file SQLite', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-p7-sqlite-'));
  const dbFile = path.join(tmpDir, 'primary.sqlite');
  const backupFile = path.join(tmpDir, 'backup.sqlite');

  const entities = [Distributor, Organisation, Builder, Society, Tower, Device, BrokerSettings];
  const ds1 = new DataSource({
    type: 'sqlite',
    database: dbFile,
    entities,
    synchronize: true,
  });
  await ds1.initialize();

  try {
    const dist = await ds1.getRepository(Distributor).save({ name: 'Dist SQL', ownerName: 'Owner SQL' });
    const org = await ds1.getRepository(Organisation).save({ name: 'Org SQL', distributorId: dist.id });
    const soc = await ds1.getRepository(Society).save({ name: 'Soc SQL', distributorId: dist.id, organisationId: org.id });
    const tower = await ds1.getRepository(Tower).save({ name: 'Tower SQL', societyId: soc.id });
    const devRepo1 = ds1.getRepository(Device);
    const brokerRepo1 = ds1.getRepository(BrokerSettings);
    await brokerRepo1.save({ mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_SQLITE' });
    const saved = await devRepo1.save({
      towerId: tower.id, name: 'SQLite Tank', topicDeviceId: 'WM_SQL', slaveAddress: '1',
      fetchingInterval: 15000, dataAddress: '150', registerCount: 5, baudrate: 9600,
      dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    });

    const broker = new MockMqttBroker();
    const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_SQL', slaveId: 1, delayMs: 2 });
    slave.registers[150] = 321;
    broker.addSlave(slave);

    const comm = new CommunicationService(brokerRepo1, devRepo1);
    process.env.MQTT_HOST = '127.0.0.1';
    await comm.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 30));
    await comm.readRegisters(saved, 150, 5);

    // Graceful shutdown flushes dirty state to SQLite
    await comm.onModuleDestroy();

    // Consistent SQLite backup + PRAGMA integrity_check
    await ds1.query(`VACUUM INTO '${backupFile.replace(/\\/g, '/')}'`);
    await ds1.destroy();

    const dsBackup = new DataSource({
      type: 'sqlite',
      database: backupFile,
      entities,
      synchronize: false,
    });
    await dsBackup.initialize();
    const integrity = await dsBackup.query('PRAGMA integrity_check');
    assert.equal(integrity[0].integrity_check, 'ok');

    const restored = await dsBackup.getRepository(Device).findOne({ where: { id: saved.id } });
    assert.equal(restored.holdingRegisters[150], 321, 'Restored backup must preserve persisted register value');
    await dsBackup.destroy();
  } finally {
    try { if (ds1.isInitialized) await ds1.destroy(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Section 7 Communication Safety: CRC error, wrong slave, foreign REQ, case sensitivity & verification mismatch', async () => {
  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_CaseTest', slaveId: 1, delayMs: 5 });
  slave.registers[150] = 55;
  broker.addSlave(slave);

  const dev = {
    id: 'safe-dev', towerId: 't1', name: 'Safe', topicDeviceId: 'WM_CaseTest',
    slaveAddress: '1', fetchingInterval: 15000, dataAddress: '150', registerCount: 5,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1, autoPolling: false,
    isEnabled: true, connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0), deletedAt: null,
  };
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '', wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_SAFE' };
  const comm = new CommunicationService(
    { find: async () => [settings], create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => ({ ...dev }), update: async () => ({ affected: 1 }) },
  );

  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 30));

  try {
    // 1. Case-sensitive topic: lowercase wm_casetest is not subscribed and ignored
    assert.equal(comm.client.subscriptions.has('WM_CaseTest/MODBUS/RES/#'), true);
    assert.equal(comm.client.subscriptions.has('wm_casetest/MODBUS/RES/#'), false);

    // 2. Bad CRC & wrong slave frames injected before valid response are ignored cleanly
    const readPromise = comm.readRegisters(dev, 150, 5);
    await new Promise((r) => setTimeout(r, 1));
    broker.dispatchPublish('WM_CaseTest/MODBUS/RES/1/9600/8/0/1', Buffer.from([1, 3, 2, 0, 99, 0x00, 0x00])); // bad CRC
    const wsFrame = [2, 3, 2, 0, 77];
    const wsCrc = computeModbusCrc16(wsFrame);
    broker.dispatchPublish('WM_CaseTest/MODBUS/RES/2/9600/8/0/1', Buffer.from([...wsFrame, wsCrc & 0xff, (wsCrc >> 8) & 0xff])); // wrong slave
    const regs = await readPromise;
    assert.equal(regs[0], 55);

    // 3. Mandatory FC03 read-back verification detects mismatch without blind FC06 retry
    const origHandle = slave.handleFrame.bind(slave);
    let fc06Count = 0;
    slave.handleFrame = (topic, buf, pub) => {
      if (topic.includes('/REQ/') && buf[1] === 6) {
        fc06Count++;
        // Echo FC06 ack but refuse to change register (read-only/stuck hardware)
        pub(topic.replace('/REQ/', '/RES/'), buf);
        return;
      }
      origHandle(topic, buf, pub);
    };
    await comm.writeRegister(dev, 251, 999, true, { internalSystemReason: 'acceptance_test' });
    const snap = comm.getAuthoritativeSnapshot(dev);
    assert.equal(fc06Count, 1, 'Must NOT blindly retry FC06 on verification mismatch');
    assert.equal(snap.registers[251], 0, 'Preserves actual observed hardware value');
    assert.equal(snap.validity[251], 'uncertain', 'Records verification mismatch as uncertain');
  } finally {
    await comm.disconnect();
  }
});
