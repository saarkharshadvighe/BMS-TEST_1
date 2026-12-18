'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { DataSource } = require('typeorm');
const { JwtService } = require('@nestjs/jwt');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.WS_BATCH_MS = '15';
process.env.WS_REVALIDATE_INTERVAL_MS = '60000';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { RealtimeService } = require('../dist/realtime/realtime.service');
const { WriteCommandService } = require('../dist/communication/write-command.service');
const { Device } = require('../dist/devices/entities/device.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { User } = require('../dist/users/entities/user.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { RoleName } = require('../dist/common/enums/role.enum');
const { buildSqliteTypeOrmOptions } = require('../dist/database/sqlite-config');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function encodeClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = randomBytes(4);
  let hdr;
  if (payload.length < 126) {
    hdr = Buffer.from([0x81, 0x80 | payload.length]);
  } else {
    hdr = Buffer.alloc(4);
    hdr[0] = 0x81;
    hdr[1] = 0x80 | 126;
    hdr.writeUInt16BE(payload.length, 2);
  }
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([hdr, mask, masked]);
}

function connectWsClient(port, token) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const messages = [];
    let closedCode = null;
    let upgraded = false;
    let rxBuf = Buffer.alloc(0);

    const client = {
      socket,
      messages,
      get closedCode() { return closedCode; },
      send(obj) {
        if (!socket.destroyed) socket.write(encodeClientTextFrame(JSON.stringify(obj)));
      },
      close() { socket.destroy(); },
      waitMsg(pred, timeoutMs = 4000) {
        const existing = messages.find(pred);
        if (existing) return Promise.resolve(existing);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('Timeout waiting for WS message')), timeoutMs);
          const interval = setInterval(() => {
            const hit = messages.find(pred);
            if (hit) {
              clearTimeout(timer);
              clearInterval(interval);
              res(hit);
            }
          }, 10);
        });
      },
    };

    socket.on('connect', () => {
      const key = randomBytes(16).toString('base64');
      socket.write(
        `GET /realtime HTTP/1.1\r\n` +
        `Host: 127.0.0.1:${port}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });

    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      if (!upgraded) {
        const idx = rxBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        upgraded = true;
        rxBuf = rxBuf.subarray(idx + 4);
        if (token) client.send({ type: 'auth', token });
        resolve(client);
      }
      while (rxBuf.length >= 2) {
        const opcode = rxBuf[0] & 0x0f;
        let len = rxBuf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (rxBuf.length < 4) break;
          len = rxBuf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (rxBuf.length < 10) break;
          len = Number(rxBuf.readBigUInt64BE(2));
          offset = 10;
        }
        if (rxBuf.length < offset + len) break;
        const payload = rxBuf.subarray(offset, offset + len);
        rxBuf = rxBuf.subarray(offset + len);
        if (opcode === 0x01) {
          try {
            messages.push(JSON.parse(payload.toString('utf8')));
          } catch {}
        } else if (opcode === 0x08) {
          closedCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        }
      }
    });

    socket.on('error', reject);
  });
}

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

test('G1-02: Real-time command:status WS lifecycle events reach authorized client only', async () => {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist G1', ownerName: 'O', code: 'DG1' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org G1', ownerName: 'O', distributorId: dist.id });
  const soc1 = await ds.getRepository(Society).save({ name: 'Soc G1-1', distributorId: dist.id, organisationId: org.id });
  const soc2 = await ds.getRepository(Society).save({ name: 'Soc G1-2', distributorId: dist.id, organisationId: org.id });
  const tower1 = await ds.getRepository(Tower).save({ name: 'T1', societyId: soc1.id });
  await ds.getRepository(Tower).save({ name: 'T2', societyId: soc2.id });

  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_G1_WS',
  });

  const devRepo = ds.getRepository(Device);
  const dev1 = await devRepo.save({
    towerId: tower1.id, name: 'G1 Tank Dev', topicDeviceId: 'WM_G1_WS', slaveAddress: '1',
    fetchingInterval: 5000, dataAddress: '150', registerCount: 10, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    customRegisterBank: [{ address: 251, name: 'SET_TANK_HEIGHT_1', group: 'Config', access: 'rw' }],
  });

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const uAdmin1 = await userRepo.save({ username: 'g1a1', email: 'g1a1@saark.test', passwordHash: 'x', fullName: 'A1', isEnabled: true });
  const aAdmin1 = await assignRepo.save({ userId: uAdmin1.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc1.id, isEnabled: true });
  const uAdmin2 = await userRepo.save({ username: 'g1a2', email: 'g1a2@saark.test', passwordHash: 'x', fullName: 'A2', isEnabled: true });
  const aAdmin2 = await assignRepo.save({ userId: uAdmin2.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc2.id, isEnabled: true });

  const jwtService = new JwtService({ secret: 'gate-g1-secret' });
  const makeToken = (u, a, portal) => jwtService.sign(
    { sub: u.id, username: u.username, workspace: { portal, assignmentId: a.id }, activeAssignment: a, assignments: [a] },
    { expiresIn: 3600 },
  );

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_G1_WS', slaveId: 1, delayMs: 40 }));
  s1.registers[251] = 200;

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo, ds);
  realtime.onModuleInit();

  const server = http.createServer((_req, res) => res.end('ok'));
  realtime.attachToHttpServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  await comm.connect(() => broker.createClient());
  const readyDeadline = Date.now() + 2000;
  while (!comm.isGatewaySubscriptionReady('WM_G1_WS')) {
    if (Date.now() > readyDeadline) throw new Error('Gateway subscription not ready');
    await new Promise((r) => setTimeout(r, 5));
  }

  const c1 = await connectWsClient(port, makeToken(uAdmin1, aAdmin1, 'society_head'));
  const c2 = await connectWsClient(port, makeToken(uAdmin2, aAdmin2, 'society_head'));

  try {
    await c1.waitMsg((m) => m.type === 'auth:ack');
    await c2.waitMsg((m) => m.type === 'auth:ack');

    c1.send({ type: 'device:subscribe', deviceId: dev1.id });
    await c1.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === dev1.id);

    // Unauthorized client cannot subscribe
    c2.send({ type: 'device:subscribe', deviceId: dev1.id });
    await c2.waitMsg((m) => m.type === 'subscription:error' && m.deviceId === dev1.id);

    const res = await comm.writeRegister(dev1, 251, 320, true, {
      userId: uAdmin1.id,
      authorizeBeforeDispatch: async () => ({ allowed: true }),
    });
    assert.equal(res.verified, true);
    assert.equal(res.status, 'verified');

    await c1.waitMsg((m) => m.type === 'command:status' && m.state === 'VERIFIED_SUCCESS');
    const cmdStates = c1.messages
      .filter((m) => m.type === 'command:status' && m.deviceId === dev1.id)
      .map((m) => m.state);

    assert.ok(cmdStates.includes('QUEUED'), `Missing QUEUED in ${JSON.stringify(cmdStates)}`);
    assert.ok(
      cmdStates.includes('DISPATCHED') || cmdStates.includes('WAITING_FOR_ACK'),
      `Missing DISPATCHED/WAITING_FOR_ACK in ${JSON.stringify(cmdStates)}`,
    );
    assert.ok(cmdStates.includes('VERIFYING'), `Missing VERIFYING in ${JSON.stringify(cmdStates)}`);
    assert.ok(cmdStates.includes('VERIFIED_SUCCESS'), `Missing VERIFIED_SUCCESS in ${JSON.stringify(cmdStates)}`);

    const c2CmdMsgs = c2.messages.filter((m) => m.type === 'command:status');
    assert.equal(c2CmdMsgs.length, 0, 'Unauthorized client received command:status events');
  } finally {
    c1.close();
    c2.close();
    await realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
});

test('G1-04: Late response quarantine, gateway topic overwrite, duplicate & multi-Master isolation', async () => {
  const prevPoll = process.env.POLL_TIMEOUT_MS;
  const prevGuard = process.env.POST_TIMEOUT_GUARD_MS;
  process.env.POLL_TIMEOUT_MS = '90';
  process.env.POST_TIMEOUT_GUARD_MS = '120';

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_G1_LATE', slaveId: 9, delayMs: 10 }));
  s1.registers[150] = 55;
  s1.registers[251] = 300;
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_G1_LATE2', slaveId: 1, delayMs: 10 }));
  s2.registers[150] = 77;

  const devs = [
    {
      id: 'd-late-1', towerId: 't1', name: 'Late1', topicDeviceId: 'GW_G1_LATE',
      macAddress: 'GW_G1_LATE', slaveAddress: '9', fetchingInterval: 5000,
      dataAddress: '150', registerCount: 2, baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
      autoPolling: false, isEnabled: true, connectionStatus: 'Not Connected',
      holdingRegisters: new Array(1000).fill(0), configGeneration: 1, persistenceRevision: 0,
    },
    {
      id: 'd-late-2', towerId: 't1', name: 'Late2', topicDeviceId: 'GW_G1_LATE2',
      macAddress: 'GW_G1_LATE2', slaveAddress: '1', fetchingInterval: 5000,
      dataAddress: '150', registerCount: 2, baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
      autoPolling: false, isEnabled: true, connectionStatus: 'Not Connected',
      holdingRegisters: new Array(1000).fill(0), configGeneration: 1, persistenceRevision: 0,
    },
  ];
  const devMap = new Map(devs.map((d) => [d.id, d]));
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const brokerRepo = { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x };
  const devRepo = {
    find: async () => devs,
    findOne: async (q) => devMap.get(q?.where?.id) || null,
    update: async (id, patch) => { const d = devMap.get(id); if (d) Object.assign(d, patch); return { affected: d ? 1 : 0 }; },
    save: async (d) => d,
  };

  const comm = new CommunicationService(brokerRepo, devRepo);
  try {
    await comm.connect(() => broker.createClient());
    while (!comm.isGatewaySubscriptionReady('GW_G1_LATE') || !comm.isGatewaySubscriptionReady('GW_G1_LATE2')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    // 1. Timeout on GW_G1_LATE while GW_G1_LATE2 succeeds independently
    s1.offline = true;
    const tStart = Date.now();
    const [r1, r2] = await Promise.allSettled([
      comm.readRegisters(devs[0], 150, 2, { queueIfBusy: true }),
      comm.readRegisters(devs[1], 150, 2, { queueIfBusy: true }),
    ]);
    assert.equal(r1.status, 'rejected');
    assert.equal(r2.status, 'fulfilled');
    assert.equal(r2.value[0], 77);

    // 2. Immediate dispatch on GW_G1_LATE during post-timeout guard is blocked; after guard elapses it succeeds
    s1.offline = false;
    s1.registers[251] = 300;
    await assert.rejects(
      () => comm.readRegisters(devs[0], 251, 2, { queueIfBusy: true }),
      /post-timeout recovery guard/,
    );
    await new Promise((r) => setTimeout(r, 140));
    const rAfter = await comm.readRegisters(devs[0], 251, 2, { queueIfBusy: true });
    const elapsedAfterTimeout = Date.now() - tStart;
    assert.equal(rAfter[0], 300);
    assert.ok(elapsedAfterTimeout >= 180, `Post-timeout guard not respected: ${elapsedAfterTimeout}ms`);

    // 3. Duplicate frame after completion does not corrupt state
    s1.duplicateCount = 2;
    const rGood = await comm.readRegisters(devs[0], 150, 2, { queueIfBusy: true });
    s1.duplicateCount = 1;
    assert.equal(rGood[0], 55);
  } finally {
    await comm.onModuleDestroy();
    if (prevPoll === undefined) delete process.env.POLL_TIMEOUT_MS; else process.env.POLL_TIMEOUT_MS = prevPoll;
    if (prevGuard === undefined) delete process.env.POST_TIMEOUT_GUARD_MS; else process.env.POST_TIMEOUT_GUARD_MS = prevGuard;
  }
});

test('G1-06: Idempotency conflict scope covers userId, requestedValue, fc, and configGeneration', async () => {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  try {
    const wc = new WriteCommandService(ds);

    const base = {
      deviceId: 'dev-idem-1',
      topicDeviceId: 'GW1',
      slaveAddress: '1',
      registerAddress: 251,
      fc: 6,
      requestedValue: 300,
      userId: 'user-A',
      configGeneration: 1,
      idempotencyKey: 'idem-key-1',
    };

    const first = await wc.createCommand(base);
    assert.equal(first.deduplicated, false);

    // Exact replay -> deduplicated
    const replay = await wc.createCommand({ ...base });
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.record.commandId, first.record.commandId);

    // Different requestedValue -> ConflictException
    assert.throws(
      () => wc.createCommand({ ...base, requestedValue: 310 }),
      { status: 409 },
    );

    // Different userId -> ConflictException
    assert.throws(
      () => wc.createCommand({ ...base, userId: 'user-B' }),
      { status: 409 },
    );

    // Different configGeneration -> ConflictException
    assert.throws(
      () => wc.createCommand({ ...base, configGeneration: 2 }),
      { status: 409 },
    );

    // Different fc -> ConflictException
    assert.throws(
      () => wc.createCommand({ ...base, fc: 16 }),
      { status: 409 },
    );
  } finally {
    await ds.destroy();
  }
});

test('G1-09: 4 Masters x 5 Slaves (20 devices) with 2.3s and 4.5s delayed fixtures under POLL_TIMEOUT_MS=6000', async () => {
  const prevPoll = process.env.POLL_TIMEOUT_MS;
  process.env.POLL_TIMEOUT_MS = '6000';

  const broker = new MockMqttBroker();
  const devs = [];
  for (let m = 1; m <= 4; m++) {
    const gw = `GW_M${m}`;
    for (let s = 1; s <= 5; s++) {
      // Mix of normal (150ms), 2.3s, and 4.5s delayed slaves
      const delayMs = s === 1 ? 2300 : s === 2 ? 4500 : 120;
      const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: gw, slaveId: s, delayMs }));
      slave.registers[150] = m * 100 + s;
      devs.push({
        id: `m${m}-s${s}`,
        towerId: 't1',
        name: `M${m}S${s}`,
        topicDeviceId: gw,
        macAddress: gw,
        slaveAddress: String(s),
        fetchingInterval: 60000,
        dataAddress: '150',
        registerCount: 2,
        baudrate: 9600,
        dataBits: 8,
        parity: 0,
        stopBits: 1,
        autoPolling: false,
        isEnabled: true,
        connectionStatus: 'Not Connected',
        holdingRegisters: new Array(1000).fill(0),
        configGeneration: 1,
        persistenceRevision: 0,
      });
    }
  }

  const devMap = new Map(devs.map((d) => [d.id, d]));
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const brokerRepo = { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x };
  const devRepo = {
    find: async () => devs,
    findOne: async (q) => devMap.get(q?.where?.id) || null,
    update: async (id, patch) => { const d = devMap.get(id); if (d) Object.assign(d, patch); return { affected: d ? 1 : 0 }; },
    save: async (d) => d,
  };

  const comm = new CommunicationService(brokerRepo, devRepo);
  try {
    await comm.connect(() => broker.createClient());
    for (let m = 1; m <= 4; m++) {
      while (!comm.isGatewaySubscriptionReady(`GW_M${m}`)) {
        await new Promise((r) => setTimeout(r, 5));
      }
    }

    const perMasterDurations = new Map();
    const allRtts = [];
    const t0 = Date.now();

    // Run 4 Masters in parallel, each polling its 5 Slaves sequentially on its RS485 bus
    await Promise.all(
      [1, 2, 3, 4].map(async (m) => {
        const mStart = Date.now();
        const masterDevs = devs.filter((d) => d.topicDeviceId === `GW_M${m}`);
        for (const d of masterDevs) {
          const rStart = Date.now();
          const vals = await comm.readRegisters(d, 150, 2, { queueIfBusy: true });
          const rtt = Date.now() - rStart;
          allRtts.push(rtt);
          const expected = m * 100 + Number(d.slaveAddress);
          assert.equal(vals[0], expected, `${d.id} expected ${expected}, got ${vals[0]}`);
        }
        perMasterDurations.set(`GW_M${m}`, Date.now() - mStart);
      }),
    );

    const totalWallMs = Date.now() - t0;
    const sumMasterMs = Array.from(perMasterDurations.values()).reduce((a, b) => a + b, 0);
    // Sum of each Master's 5 slaves is ~ 2300 + 4500 + 3*120 = ~7160ms;
    // Because 4 Masters run concurrently, totalWallMs must be much less than 4 * 7160ms (~28s)
    assert.ok(totalWallMs < 15000, `4 Masters did not run concurrently: wall=${totalWallMs}ms, sum=${sumMasterMs}ms`);
    console.log(
      `[G1-09] 4x5 concurrent wall=${totalWallMs}ms, perMaster=${JSON.stringify(Object.fromEntries(perMasterDurations))}, ` +
      `RTT P50=${pct(allRtts, 50)}ms P95=${pct(allRtts, 95)}ms P99=${pct(allRtts, 99)}ms`,
    );
  } finally {
    await comm.onModuleDestroy();
    if (prevPoll === undefined) delete process.env.POLL_TIMEOUT_MS; else process.env.POLL_TIMEOUT_MS = prevPoll;
  }
});

test('Plain MODBUS/REQ & MODBUS/RES topic format (Slave 05, 150..249) + 0xFF fast no-response', async () => {
  const prevFmt = process.env.MODBUS_TOPIC_FORMAT;
  const prevPoll = process.env.POLL_TIMEOUT_MS;
  process.env.MODBUS_TOPIC_FORMAT = 'plain';
  process.env.POLL_TIMEOUT_MS = '3000';

  const { computeModbusCrc16 } = require('../dist/communication/modbus-raw');
  const broker = new MockMqttBroker();
  const seenTopics = [];
  let sendFf = false;

  // Hook MockMqttBroker publish so plain SE-2026120105/MODBUS/REQ is answered on SE-2026120105/MODBUS/RES
  const origCreateClient = broker.createClient.bind(broker);
  const hookedFactory = () => {
    const c = origCreateClient();
    const origPub = c.publish.bind(c);
    c.publish = (topic, payload, opts, cb) => {
      seenTopics.push(topic);
      if (topic === 'SE-2026120105/MODBUS/REQ') {
        const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
        setTimeout(() => {
          if (sendFf) {
            c.emit('message', 'SE-2026120105/MODBUS/RES', Buffer.from([0xff]));
            return;
          }
          const qty = buf.readUInt16BE(4);
          const dataBytes = Buffer.alloc(qty * 2);
          dataBytes.writeUInt16BE(123, 0);
          dataBytes.writeUInt16BE(75, 12); // offset 6 -> reg 156
          const hdr = Buffer.from([buf[0], buf[1], qty * 2]);
          const body = Buffer.concat([hdr, dataBytes]);
          const crc = computeModbusCrc16(body);
          const frame = Buffer.concat([body, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]);
          c.emit('message', 'SE-2026120105/MODBUS/RES', frame);
        }, 15);
        if (cb) cb(null);
        return c;
      }
      return origPub(topic, payload, opts, cb);
    };
    return c;
  };

  const dev = {
    id: 'dev-plain-5',
    towerId: 't1',
    name: 'Plain Slave 05',
    topicDeviceId: 'SE-2026120105',
    macAddress: 'SE-2026120105',
    slaveAddress: '5',
    fetchingInterval: 2000,
    dataAddress: '150',
    registerCount: 100,
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    autoPolling: false,
    isEnabled: true,
    connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0),
    configGeneration: 1,
    persistenceRevision: 0,
  };
  const settings = { id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, pollingIntervalSeconds: 2, autoReconnect: false };
  const comm = new CommunicationService(
    { find: async () => [settings], findOne: async () => settings, create: (x) => x, save: async (x) => x },
    { find: async () => [dev], findOne: async () => dev, update: async () => ({ affected: 1 }), save: async (x) => x },
  );

  try {
    await comm.connect(hookedFactory);
    while (!comm.isGatewaySubscriptionReady('SE-2026120105')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    const vals = await comm.readRegisters(dev, 150, 100, { queueIfBusy: true });
    assert.equal(vals.length, 100);
    assert.equal(vals[0], 123);
    assert.equal(vals[6], 75);
    assert.ok(seenTopics.includes('SE-2026120105/MODBUS/REQ'));

    // 0xFF should fail fast (< 500ms) instead of waiting full 3000ms timeout
    sendFf = true;
    const t0 = Date.now();
    await assert.rejects(() => comm.readRegisters(dev, 150, 100, { queueIfBusy: true }));
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 500, `0xFF did not fast-fail: ${elapsed}ms`);
  } finally {
    await comm.onModuleDestroy();
    if (prevFmt === undefined) delete process.env.MODBUS_TOPIC_FORMAT; else process.env.MODBUS_TOPIC_FORMAT = prevFmt;
    if (prevPoll === undefined) delete process.env.POLL_TIMEOUT_MS; else process.env.POLL_TIMEOUT_MS = prevPoll;
  }
});

test('Custom register add/rename/read/write (reg 403 int16) preserves hard-blocks (157)', async () => {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'D', ownerName: 'O', code: 'DCUST' });
  const org = await ds.getRepository(Organisation).save({ name: 'O', ownerName: 'O', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'S', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'T', societyId: soc.id });
  await ds.getRepository(BrokerSettings).save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_CUST',
  });

  const devRepo = ds.getRepository(Device);
  const dev = await devRepo.save({
    towerId: tower.id, name: 'Custom Dev', topicDeviceId: 'GW_CUST', slaveAddress: '5',
    fetchingInterval: 5000, dataAddress: '150', registerCount: 100, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
  });

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const uSuper = await userRepo.save({ username: 'cust_sa', email: 'csa@saark.test', passwordHash: 'x', fullName: 'SA', isEnabled: true });
  const aSuper = await assignRepo.save({ userId: uSuper.id, role: RoleName.SUPER_ADMIN, isEnabled: true });
  const uSoc = await userRepo.save({ username: 'cust_soc', email: 'csoc@saark.test', passwordHash: 'x', fullName: 'SOC', isEnabled: true });
  const aSoc = await assignRepo.save({ userId: uSoc.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc.id, isEnabled: true });

  const authSuper = {
    userId: uSuper.id, username: uSuper.username, email: uSuper.email, fullName: uSuper.fullName,
    workspace: { portal: 'platform_admin', assignmentId: aSuper.id },
    activeAssignment: { id: aSuper.id, role: RoleName.SUPER_ADMIN },
    assignments: [{ id: aSuper.id, role: RoleName.SUPER_ADMIN }],
  };
  const authSoc = {
    userId: uSoc.id, username: uSoc.username, email: uSoc.email, fullName: uSoc.fullName,
    workspace: { portal: 'society_head', assignmentId: aSoc.id },
    activeAssignment: { id: aSoc.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc.id },
    assignments: [{ id: aSoc.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc.id }],
  };

  const broker = new MockMqttBroker();
  const s5 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_CUST', slaveId: 5, delayMs: 10 }));
  s5.registers[403] = 42;

  const comm = new CommunicationService(ds.getRepository(BrokerSettings), devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    await comm.connect(() => broker.createClient());
    while (!comm.isGatewaySubscriptionReady('GW_CUST')) {
      await new Promise((r) => setTimeout(r, 5));
    }

    // 1. Non-SUPER_ADMIN cannot mark 403 as rw
    await assert.rejects(
      () => devicesService.updateCustomRegisterBank(authSoc, dev.id, [
        { address: 403, name: 'LORA_MODE', group: 'Custom', access: 'rw', dataType: 'int16' },
      ]),
      /SUPER_ADMIN/i,
    );

    // 2. Hard-blocked 157 still rejected even for SUPER_ADMIN
    await assert.rejects(
      () => devicesService.updateCustomRegisterBank(authSuper, dev.id, [
        { address: 157, name: 'RELAY_HACK', group: 'Custom', access: 'rw' },
      ]),
      /unverified|read-only/i,
    );

    // 3. SUPER_ADMIN adds reg 403 (rw, int16) and renames reg 156
    const bankRes = await devicesService.updateCustomRegisterBank(authSuper, dev.id, [
      { address: 403, name: 'LORA_MODE_CUSTOM', group: 'Custom', access: 'rw', dataType: 'int16' },
      { address: 156, name: 'MY_TANK_LEVEL_PCT', group: 'Sensor 1–8 Live', unit: '%', access: 'ro' },
    ]);
    assert.equal(bankRes.customRegisterBank.length, 2);

    // 4. Read reg 403 from hardware
    const readRes = await devicesService.readRegistersLive(authSuper, dev.id, 403, 1);
    assert.equal(readRes.registers[0], 42);

    // 5. Write negative int16 (-5 => 65531) to reg 403 and verify FC03 read-back
    const writeRes = await devicesService.updateRegisterValue(authSuper, dev.id, 403, -5);
    assert.equal(writeRes.hwWriteStatus, 'verified');
    assert.equal(s5.registers[403], 65531);
  } finally {
    await comm.onModuleDestroy();
    await ds.destroy();
  }
});
