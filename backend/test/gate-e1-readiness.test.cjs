'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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
const { acquireSingleEngineLock } = require('../dist/communication/single-engine-lock');
const {
  inspectSqliteCompatibility,
  adoptOrMigrateSqliteDatabase,
  createConsistentSqliteBackup,
  restoreConsistentSqliteBackup,
} = require('../dist/database/migration-runner');
const { buildSqliteTypeOrmOptions } = require('../dist/database/sqlite-config');
const { APP_ENTITIES } = require('../dist/database/data-source');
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
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function encodeClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = randomBytes(4);
  const hdr = payload.length < 126
    ? Buffer.from([0x81, 0x80 | payload.length])
    : (() => { const b = Buffer.alloc(4); b[0] = 0x81; b[1] = 0x80 | 126; b.writeUInt16BE(payload.length, 2); return b; })();
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([hdr, mask, masked]);
}

function connectWs(port, token, origin) {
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
      send(obj) { if (!socket.destroyed) socket.write(encodeClientTextFrame(JSON.stringify(obj))); },
      close() { socket.destroy(); },
      waitMsg(pred, timeoutMs = 2000) {
        const hit = messages.find(pred);
        if (hit) return Promise.resolve(hit);
        return new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('waitMsg timeout')), timeoutMs);
          const iv = setInterval(() => {
            const m = messages.find(pred);
            if (m) { clearTimeout(t); clearInterval(iv); res(m); }
          }, 10);
        });
      },
    };
    socket.on('connect', () => {
      const key = randomBytes(16).toString('base64');
      const originHdr = origin ? `Origin: ${origin}\r\n` : '';
      socket.write(`GET /realtime HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${originHdr}Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      if (!upgraded) {
        const idx = rxBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = rxBuf.subarray(0, idx).toString('utf8');
        if (!head.startsWith('HTTP/1.1 101')) {
          socket.destroy();
          return reject(new Error(`WS upgrade rejected: ${head.split('\r\n')[0]}`));
        }
        upgraded = true;
        rxBuf = rxBuf.subarray(idx + 4);
        if (token) client.send({ type: 'auth', token });
        resolve(client);
      }
      while (rxBuf.length >= 2) {
        const op = rxBuf[0] & 0x0f;
        let len = rxBuf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (rxBuf.length < 4) break; len = rxBuf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (rxBuf.length < 10) break; len = Number(rxBuf.readBigUInt64BE(2)); off = 10; }
        if (rxBuf.length < off + len) break;
        const payload = rxBuf.subarray(off, off + len);
        rxBuf = rxBuf.subarray(off + len);
        if (op === 0x8 && payload.length >= 2) closedCode = payload.readUInt16BE(0);
        else if (op === 0x1) { try { messages.push(JSON.parse(payload.toString('utf8'))); } catch {} }
      }
    });
    socket.on('error', reject);
  });
}

test('Gate E1 GB-PENDING-02: Complete SQLite compatibility, rejection of unknown/partial/corrupt DBs & restore', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-ge1-db-'));
  try {
    // 1. Empty DB rejected without allowInitEmpty, initialized with allowInitEmpty=true
    const emptyDb = path.join(tmpDir, 'empty.sqlite');
    const dsEmpty = new DataSource({ ...buildSqliteTypeOrmOptions(APP_ENTITIES), database: emptyDb, synchronize: false });
    await dsEmpty.initialize();
    await assert.rejects(() => adoptOrMigrateSqliteDatabase(dsEmpty, { allowInitEmpty: false }), /empty/i);
    const initRes = await adoptOrMigrateSqliteDatabase(dsEmpty, { allowInitEmpty: true });
    assert.equal(initRes.status, 'initialized_empty');
    await dsEmpty.destroy();

    // 2. Unknown DB with unrelated table rejected cleanly without schema mutation
    const unkDb = path.join(tmpDir, 'unknown.sqlite');
    const dsUnk = new DataSource({ ...buildSqliteTypeOrmOptions(APP_ENTITIES), database: unkDb, synchronize: false });
    await dsUnk.initialize();
    await dsUnk.query('CREATE TABLE unrelated_app (id INTEGER PRIMARY KEY, val TEXT)');
    const cUnk = await inspectSqliteCompatibility(dsUnk);
    assert.equal(cUnk.state, 'unknown');
    await assert.rejects(() => adoptOrMigrateSqliteDatabase(dsUnk, { allowInitEmpty: true }), /unrelated tables/i);
    await dsUnk.destroy();

    // 3. Partial app schema missing devices rejected cleanly
    const partDb = path.join(tmpDir, 'partial.sqlite');
    const dsPart = new DataSource({ ...buildSqliteTypeOrmOptions(APP_ENTITIES), database: partDb, synchronize: false });
    await dsPart.initialize();
    await dsPart.query('CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, password_hash TEXT, is_enabled INTEGER)');
    const cPart = await inspectSqliteCompatibility(dsPart);
    assert.equal(cPart.state, 'incompatible');
    await assert.rejects(() => adoptOrMigrateSqliteDatabase(dsPart), /missing required table/i);
    await dsPart.destroy();

    // 4. Unsupported migration history rejected
    const unsupDb = path.join(tmpDir, 'unsup.sqlite');
    fs.copyFileSync(emptyDb, unsupDb);
    const dsUnsup = new DataSource({ ...buildSqliteTypeOrmOptions(APP_ENTITIES), database: unsupDb, synchronize: false });
    await dsUnsup.initialize();
    await dsUnsup.query(`INSERT INTO migrations (timestamp, name) VALUES (9999999999999, 'UnknownFutureMigration')`);
    await assert.rejects(() => adoptOrMigrateSqliteDatabase(dsUnsup), /Unsupported migration/i);
    await dsUnsup.destroy();

    // 5. Consistent backup & verified restore + corrupt backup rejection
    const dsSrc = new DataSource({ ...buildSqliteTypeOrmOptions(APP_ENTITIES), database: emptyDb, synchronize: false });
    await dsSrc.initialize();
    const bkp = path.join(tmpDir, 'consistent.sqlite');
    const bkpRes = await createConsistentSqliteBackup(dsSrc, bkp);
    assert.equal(bkpRes.ok, true);
    await dsSrc.destroy();

    const restoredDb = path.join(tmpDir, 'restored.sqlite');
    const rstRes = await restoreConsistentSqliteBackup(bkp, restoredDb);
    assert.equal(rstRes.ok, true);

    const corruptBkp = path.join(tmpDir, 'corrupt.sqlite');
    fs.writeFileSync(corruptBkp, 'not-a-sqlite-file');
    await assert.rejects(() => restoreConsistentSqliteBackup(corruptBkp, path.join(tmpDir, 'nope.sqlite')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Gate E1 GE-OPEN-01: Single active polling engine lock, conflict rejection & stale PID recovery', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-ge1-lock-'));
  const lockPath = path.join(tmpDir, 'engine.lock');
  try {
    // 1. Live process conflict rejected
    fs.writeFileSync(lockPath, JSON.stringify({ pid: process.ppid || 1, engine: 'other' }));
    // If ppid is alive, acquireSingleEngineLock must reject
    assert.throws(() => acquireSingleEngineLock(lockPath), /Single-engine conflict/);

    // 2. Stale dead PID recovered cleanly
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 99999999, engine: 'crashed' }));
    const handle = acquireSingleEngineLock(lockPath);
    assert.equal(handle.pid, process.pid);
    handle.release();
    assert.equal(fs.existsSync(lockPath), false);

    // 3. Multi-replica and iot-worker flags rejected
    process.env.MULTI_REPLICA = 'true';
    assert.throws(() => acquireSingleEngineLock(lockPath), /multi-replica/i);
    delete process.env.MULTI_REPLICA;

    process.env.IOT_WORKER_ENABLED = 'true';
    assert.throws(() => acquireSingleEngineLock(lockPath), /iot-stack worker/i);
    delete process.env.IOT_WORKER_ENABLED;
  } finally {
    delete process.env.MULTI_REPLICA;
    delete process.env.IOT_WORKER_ENABLED;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Gate E1 GD-PENDING-01, GD-PENDING-02, GD-PENDING-03 & GD-PENDING-05 (Restart Recovery + Origin Allowlist)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-ge1-rt-'));
  const dbPath = path.join(tmpDir, 'app.sqlite');
  const prevOrigins = process.env.WS_ALLOWED_ORIGINS;
  const prevMaxSubs = process.env.WS_MAX_SUBS_PER_CLIENT;
  process.env.WS_ALLOWED_ORIGINS = 'https://bms.local';
  process.env.WS_MAX_SUBS_PER_CLIENT = '2';

  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: dbPath, synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist E1', ownerName: 'Owner', code: 'DE1' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org E1', ownerName: 'Owner', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc E1', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower E1', societyId: soc.id });
  await ds.getRepository(BrokerSettings).save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_E1',
  });
  const devRepo = ds.getRepository(Device);
  const devs = [];
  for (let i = 1; i <= 3; i++) {
    devs.push(await devRepo.save({
      towerId: tower.id, name: `E1-${i}`, topicDeviceId: 'WM_E1', slaveAddress: String(i),
      fetchingInterval: 1000, dataAddress: '150', registerCount: 5, baudrate: 9600,
      dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
      connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    }));
  }
  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const uSuper = await userRepo.save({ username: 'e1sa', email: 'e1@saark.test', passwordHash: 'x', fullName: 'E1', isEnabled: true });
  const aSuper = await assignRepo.save({ userId: uSuper.id, role: RoleName.SUPER_ADMIN, isEnabled: true });
  const jwtService = new JwtService({ secret: 'e1-secret' });
  const tok = jwtService.sign({ sub: uSuper.id, username: uSuper.username, workspace: { portal: 'platform_admin', assignmentId: aSuper.id }, activeAssignment: aSuper, assignments: [aSuper] }, { expiresIn: 3600 });

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_E1', slaveId: 1, delayMs: 10 }));
  s1.registers[150] = 84;

  let comm = new CommunicationService(ds.getRepository(BrokerSettings), devRepo, ds);
  let devicesService = new DevicesService(devRepo, ds.getRepository(Tower), ds.getRepository(Society), ds.getRepository(Organisation), ds.getRepository(Distributor), ds, { log: async () => {} }, comm);
  let realtime = new RealtimeService(comm, devicesService, jwtService, userRepo, ds);
  realtime.onModuleInit();

  const server = http.createServer((_req, res) => res.end('ok'));
  realtime.attachToHttpServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('WM_E1')) await new Promise((r) => setTimeout(r, 5));

  try {
    // Disallowed origin rejected with 403
    await assert.rejects(() => connectWs(port, tok, 'https://evil.example'), /403/);

    const c = await connectWs(port, tok, 'https://bms.local');
    await c.waitMsg((m) => m.type === 'auth:ack');

    // GD-PENDING-03: Concurrent subscribe flood respects WS_MAX_SUBS_PER_CLIENT=2 atomically
    const origFindOne = devicesService.findOne.bind(devicesService);
    let releaseFind;
    const findHold = new Promise((r) => { releaseFind = r; });
    devicesService.findOne = async (u, id) => { await findHold; return origFindOne(u, id); };
    c.send({ type: 'device:subscribe', deviceId: devs[0].id });
    c.send({ type: 'device:subscribe', deviceId: devs[1].id });
    c.send({ type: 'device:subscribe', deviceId: devs[2].id });
    const limitErr = await c.waitMsg((m) => m.type === 'subscription:error' && m.error.includes('Subscription limit (2)'));
    assert.equal(limitErr.deviceId, devs[2].id);
    releaseFind();
    devicesService.findOne = origFindOne;
    await c.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === devs[0].id);

    // GD-PENDING-01: Paused invalidateAll() suspends delivery immediately until DB sweep finishes
    let enterSweep;
    const sweepEntered = new Promise((r) => { enterSweep = r; });
    let releaseSweep;
    const sweepHold = new Promise((r) => { releaseSweep = r; });
    devicesService.findOne = async (u, id) => { enterSweep(); await sweepHold; return origFindOne(u, id); };
    const invP = realtime.invalidateAll();
    await sweepEntered;
    const deltasBeforePause = c.messages.filter((m) => m.type === 'device:delta').length;
    s1.registers[150] = 85;
    await comm.readRegisters(devs[0], 150, 1);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(c.messages.filter((m) => m.type === 'device:delta').length, deltasBeforePause, '0 deltas while invalidateAll sweep pending');
    devicesService.findOne = origFindOne;
    releaseSweep();
    await invP;

    // GD-PENDING-02: sendJson backpressure bounds repeated resync/snapshot traffic
    const wsClient = Array.from(realtime['clients'])[0];
    Object.defineProperty(wsClient.socket, 'writableLength', { get: () => 512 * 1024, configurable: true });
    realtime['sendJson'](wsClient, { type: 'device:snapshot', deviceId: devs[0].id });
    assert.ok(realtime.getMetrics().backpressureDrops >= 1);
    realtime['sendJson'](wsClient, { type: 'device:resync_required', deviceId: devs[0].id });
    assert.ok(realtime.getMetrics().slowClientDisconnects >= 1);
    c.close();

    // Flush to SQLite & simulate clean backend restart (GD-PENDING-05)
    await comm.stateStore.flushDeviceState(devs[0].id);
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();

    // Restart with same temp SQLite DB
    const ds2 = new DataSource({ ...opts, database: dbPath, synchronize: false });
    await ds2.initialize();
    const comm2 = new CommunicationService(ds2.getRepository(BrokerSettings), ds2.getRepository(Device), ds2);
    const devicesService2 = new DevicesService(ds2.getRepository(Device), ds2.getRepository(Tower), ds2.getRepository(Society), ds2.getRepository(Organisation), ds2.getRepository(Distributor), ds2, { log: async () => {} }, comm2);
    const realtime2 = new RealtimeService(comm2, devicesService2, jwtService, ds2.getRepository(User), ds2);
    realtime2.onModuleInit();
    const server2 = http.createServer((_req, res) => res.end('ok'));
    realtime2.attachToHttpServer(server2);
    await new Promise((r) => server2.listen(0, '127.0.0.1', r));
    const port2 = server2.address().port;

    const snapRestart = comm2.getAuthoritativeSnapshot(await ds2.getRepository(Device).findOne({ where: { id: devs[0].id } }));
    assert.equal(snapRestart.registers[150], 85);
    assert.equal(snapRestart.validity[150], 'persisted', 'Restarted DB values must be last-known persisted, not observed');

    const c2 = await connectWs(port2, tok, 'https://bms.local');
    await c2.waitMsg((m) => m.type === 'auth:ack');
    c2.send({ type: 'device:subscribe', deviceId: devs[0].id });
    const postRestartSnap = await c2.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === devs[0].id);
    assert.equal(postRestartSnap.registerValues[150], 85);

    c2.close();
    realtime2.onModuleDestroy();
    await comm2.onModuleDestroy();
    await new Promise((r) => server2.close(r));
    await ds2.destroy();
  } finally {
    if (prevOrigins === undefined) delete process.env.WS_ALLOWED_ORIGINS;
    else process.env.WS_ALLOWED_ORIGINS = prevOrigins;
    if (prevMaxSubs === undefined) delete process.env.WS_MAX_SUBS_PER_CLIENT;
    else process.env.WS_MAX_SUBS_PER_CLIENT = prevMaxSubs;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
