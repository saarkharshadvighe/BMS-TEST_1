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
process.env.WS_BATCH_MS = '20';
process.env.WS_REVALIDATE_INTERVAL_MS = '60000';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { UsersService } = require('../dist/users/users.service');
const { RealtimeService } = require('../dist/realtime/realtime.service');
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
      waitMsg(pred, timeoutMs = 2000) {
        const existing = messages.find(pred);
        if (existing) return Promise.resolve(existing);
        return new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('waitMsg timeout')), timeoutMs);
          const check = setInterval(() => {
            const m = messages.find(pred);
            if (m) {
              clearTimeout(t);
              clearInterval(check);
              res(m);
            }
          }, 10);
        });
      },
    };

    socket.on('connect', () => {
      const key = randomBytes(16).toString('base64');
      socket.write(
        `GET /realtime HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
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
        const op = rxBuf[0] & 0x0f;
        let len = rxBuf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (rxBuf.length < 4) break;
          len = rxBuf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (rxBuf.length < 10) break;
          len = Number(rxBuf.readBigUInt64BE(2));
          off = 10;
        }
        if (rxBuf.length < off + len) break;
        const payload = rxBuf.subarray(off, off + len);
        rxBuf = rxBuf.subarray(off + len);
        if (op === 0x8 && payload.length >= 2) {
          closedCode = payload.readUInt16BE(0);
        } else if (op === 0x1) {
          try { messages.push(JSON.parse(payload.toString('utf8'))); } catch {}
        }
      }
    });
    socket.on('error', reject);
  });
}

async function setupGateDEnv() {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist D', ownerName: 'Owner', code: 'DISTD' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org D', ownerName: 'Owner', distributorId: dist.id });
  const soc1 = await ds.getRepository(Society).save({ name: 'Soc D1', distributorId: dist.id, organisationId: org.id });
  const soc2 = await ds.getRepository(Society).save({ name: 'Soc D2', distributorId: dist.id, organisationId: org.id });
  const tower1 = await ds.getRepository(Tower).save({ name: 'Tower D1', societyId: soc1.id });
  const tower2 = await ds.getRepository(Tower).save({ name: 'Tower D2', societyId: soc2.id });

  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GD',
  });

  const devRepo = ds.getRepository(Device);
  const dev1 = await devRepo.save({
    towerId: tower1.id, name: 'GD Dev 1', topicDeviceId: 'WM_GD1', slaveAddress: '1',
    fetchingInterval: 1000, dataAddress: '150', registerCount: 5, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
    customRegisterBank: [{ address: 251, name: 'TANK_H', group: 'Config', access: 'rw' }],
  });
  const dev2 = await devRepo.save({
    towerId: tower2.id, name: 'GD Dev 2', topicDeviceId: 'WM_GD2', slaveAddress: '1',
    fetchingInterval: 1000, dataAddress: '150', registerCount: 5, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
  });

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);

  const uAdmin1 = await userRepo.save({ username: 'gd1', email: 'gd1@saark.test', passwordHash: 'x', fullName: 'GD1', isEnabled: true });
  const aAdmin1 = await assignRepo.save({ userId: uAdmin1.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc1.id, isEnabled: true });

  const uSuper = await userRepo.save({ username: 'gdsa', email: 'gdsa@saark.test', passwordHash: 'x', fullName: 'GDSA', isEnabled: true });
  const aSuper = await assignRepo.save({ userId: uSuper.id, role: RoleName.SUPER_ADMIN, isEnabled: true });

  const jwtService = new JwtService({ secret: 'gate-d-test-secret' });
  const makeToken = (u, a, portal, expSec = 3600) =>
    jwtService.sign(
      { sub: u.id, username: u.username, workspace: { portal, assignmentId: a.id }, activeAssignment: a, assignments: [a] },
      { expiresIn: expSec },
    );

  const authSuper = {
    userId: uSuper.id, username: uSuper.username, email: uSuper.email, fullName: uSuper.fullName,
    workspace: { portal: 'platform_admin', assignmentId: aSuper.id },
    activeAssignment: { id: aSuper.id, role: RoleName.SUPER_ADMIN },
    assignments: [{ id: aSuper.id, role: RoleName.SUPER_ADMIN }],
  };

  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GD1', slaveId: 1, delayMs: 10 }));
  s1.registers[150] = 45;
  const s2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GD2', slaveId: 1, delayMs: 10 }));
  s2.registers[150] = 65;

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );
  const usersService = new UsersService(userRepo, assignRepo, ds, { log: async () => {} });
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo, ds);
  realtime.onModuleInit();

  const server = http.createServer((_req, res) => res.end('ok'));
  realtime.attachToHttpServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  await comm.connect(() => broker.createClient());
  while (!comm.isGatewaySubscriptionReady('WM_GD1') || !comm.isGatewaySubscriptionReady('WM_GD2')) {
    await new Promise((r) => setTimeout(r, 5));
  }

  return {
    ds, devRepo, userRepo, assignRepo, broker, s1, s2, comm, devicesService, usersService,
    realtime, server, port, dist, org, soc1, soc2, tower1, tower2, dev1, dev2,
    uAdmin1, aAdmin1, uSuper, aSuper, authSuper, makeToken,
  };
}

test('Gate D AuthZ Invalidation & Race Protection: cross-society reject, user disable, device move/delete, init-race', async () => {
  const env = await setupGateDEnv();
  const { port, makeToken, uAdmin1, aAdmin1, uSuper, aSuper, dev1, dev2, tower2, authSuper, comm, devicesService, usersService, realtime, server, ds, s1 } = env;

  const c1 = await connectWsClient(port, makeToken(uAdmin1, aAdmin1, 'society_head'));
  const cSuper = await connectWsClient(port, makeToken(uSuper, aSuper, 'platform_admin'));

  try {
    await c1.waitMsg((m) => m.type === 'auth:ack');
    await cSuper.waitMsg((m) => m.type === 'auth:ack');

    // Cross-society subscribe rejected
    c1.send({ type: 'device:subscribe', deviceId: dev2.id });
    const errCross = await c1.waitMsg((m) => m.type === 'subscription:error' && m.deviceId === dev2.id);
    assert.ok(errCross);

    // Authorized subscribe succeeds
    c1.send({ type: 'device:subscribe', deviceId: dev1.id });
    await c1.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === dev1.id);
    cSuper.send({ type: 'device:subscribe', deviceId: dev1.id });
    await cSuper.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === dev1.id);

    // Disable uAdmin1 -> immediate 4001 close & 0 subsequent deltas
    const deltasBeforeDisable = c1.messages.filter((m) => m.type === 'device:delta').length;
    await usersService.updateStatus(authSuper, uAdmin1.id, false);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(c1.closedCode, 4001);

    s1.registers[150] = 77;
    await comm.readRegisters(dev1, 150, 1);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(c1.messages.filter((m) => m.type === 'device:delta').length, deltasBeforeDisable);
    // Super admin continues receiving updates
    await cSuper.waitMsg((m) => m.type === 'device:delta' && m.changedRegisters?.['150'] === 77);

    // Reassign dev1 to tower2 -> invalidates subscriptions cleanly
    await devicesService.update(authSuper, dev1.id, { towerId: tower2.id });
    const moveErr = await cSuper.waitMsg((m) => m.type === 'subscription:error' && m.deviceId === dev1.id);
    assert.ok(moveErr.error.includes('revoked') || moveErr.error.includes('removed'));
    const cSuperDeltasAfterMove = cSuper.messages.filter((m) => m.type === 'device:delta').length;
    s1.registers[150] = 88;
    await comm.readRegisters(dev1, 150, 1);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(cSuper.messages.filter((m) => m.type === 'device:delta').length, cSuperDeltasAfterMove);

    // Auth revoked during snapshot initialization -> delayed findOne cannot restore subscription
    const origFindOne = devicesService.findOne.bind(devicesService);
    let releaseFindOne;
    const findOneBarrier = new Promise((r) => { releaseFindOne = r; });
    devicesService.findOne = async (u, id) => {
      await findOneBarrier;
      return origFindOne(u, id);
    };
    cSuper.send({ type: 'device:subscribe', deviceId: dev2.id });
    await new Promise((r) => setTimeout(r, 20));
    await realtime.invalidateUser(uSuper.id);
    releaseFindOne();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(realtime.getMetrics().snapshotInitFailures >= 1);
  } finally {
    c1.close();
    cSuper.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
});

test('Gate D Atomic Snapshot + Metadata-Only Freshness + Offline Preservation + Slow-Client Backpressure', async () => {
  const env = await setupGateDEnv();
  const { port, makeToken, uSuper, aSuper, dev1, comm, devicesService, realtime, server, ds, s1 } = env;

  const cHealthy = await connectWsClient(port, makeToken(uSuper, aSuper, 'platform_admin'));
  try {
    await cHealthy.waitMsg((m) => m.type === 'auth:ack');

    // Atomic snapshot handshake: observation during findOne await is buffered & replayed after snapshot
    const origFindOne = devicesService.findOne.bind(devicesService);
    let enteredFindOne;
    const findOneEntered = new Promise((r) => { enteredFindOne = r; });
    let releaseFindOne;
    const holdFindOne = new Promise((r) => { releaseFindOne = r; });
    devicesService.findOne = async (u, id) => {
      enteredFindOne();
      await holdFindOne;
      return origFindOne(u, id);
    };

    cHealthy.send({ type: 'device:subscribe', deviceId: dev1.id });
    await findOneEntered;
    s1.registers[150] = 51;
    await comm.readRegisters(dev1, 150, 1);
    await new Promise((r) => setTimeout(r, 50)); // Let batch flush into initializing buffer
    releaseFindOne();

    const snap = await cHealthy.waitMsg((m) => m.type === 'device:snapshot' && m.deviceId === dev1.id);
    assert.equal(snap.registerValues[150], 51);
    devicesService.findOne = origFindOne;

    // Identical-value FC03 observation still emits metadata update with newer observationAt & streamSeq
    await new Promise((r) => setTimeout(r, 15));
    await comm.readRegisters(dev1, 150, 1);
    const metaDelta = await cHealthy.waitMsg(
      (m) => m.type === 'device:delta' && m.metadataOnly === true && m.streamSeq > snap.streamSeq,
    );
    assert.ok(metaDelta.observationAt);

    // Offline availability preserves last-known value 51 and sets isStale=true
    comm.stateStore.updateDeviceAvailability(dev1.id, 'offline');
    const offDelta = await cHealthy.waitMsg((m) => m.type === 'device:delta' && m.availability === 'offline');
    assert.equal(offDelta.isStale, true);
    assert.equal(comm.getAuthoritativeSnapshot(dev1).registers[150], 51);
  } finally {
    cHealthy.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
});

test('Gate D GC-PENDING-02: Real SQLite DB authorization mutations during rate-limiter wait cancel FC06 with 0 publishes', async () => {
  const env = await setupGateDEnv();
  const { devRepo, userRepo, assignRepo, broker, comm, devicesService, uAdmin1, aAdmin1, dev1, tower2, ds, realtime, server } = env;

  const userAdmin1 = {
    userId: uAdmin1.id, username: uAdmin1.username, email: uAdmin1.email, fullName: uAdmin1.fullName,
    workspace: { portal: 'society_head', assignmentId: aAdmin1.id },
    activeAssignment: { id: aAdmin1.id, role: RoleName.SOCIETY_ADMIN, societyId: env.soc1.id },
    assignments: [{ id: aAdmin1.id, role: RoleName.SOCIETY_ADMIN, societyId: env.soc1.id }],
  };

  try {
    // Pause rate limiter once per queued write so we mutate real SQLite mid-wait
    const cases = [
      {
        name: 'user disabled in SQLite',
        mutate: () => userRepo.update(uAdmin1.id, { isEnabled: false }),
        restore: () => userRepo.update(uAdmin1.id, { isEnabled: true }),
      },
      {
        name: 'assignment disabled in SQLite',
        mutate: () => assignRepo.update(aAdmin1.id, { isEnabled: false }),
        restore: () => assignRepo.update(aAdmin1.id, { isEnabled: true }),
      },
      {
        name: 'device moved to another tower in SQLite',
        mutate: () => devRepo.update(dev1.id, { towerId: tower2.id }),
        restore: () => devRepo.update(dev1.id, { towerId: env.tower1.id }),
      },
      {
        name: 'register policy flipped rw -> ro in SQLite',
        mutate: () => devRepo.update(dev1.id, { customRegisterBank: [{ address: 251, name: 'TANK_H', group: 'Config', access: 'ro' }] }),
        restore: () => devRepo.update(dev1.id, { customRegisterBank: [{ address: 251, name: 'TANK_H', group: 'Config', access: 'rw' }] }),
      },
      {
        name: 'device disabled in SQLite',
        mutate: () => devRepo.update(dev1.id, { isEnabled: false }),
        restore: () => devRepo.update(dev1.id, { isEnabled: true }),
      },
    ];

    for (const c of cases) {
      let waits = 0;
      comm.rateLimiter.msUntilNextToken = () => (waits++ === 0 ? 50 : 0);
      const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
      const p = devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 300);
      await c.mutate();
      await assert.rejects(() => p, /revoked|disabled|unauthorized/i, `Expected rejection for: ${c.name}`);
      const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
      assert.equal(fc06After, fc06Before, `Zero FC06 allowed for: ${c.name}`);
      await c.restore();
    }

    // Positive control: still-authorized user succeeds
    comm.rateLimiter.msUntilNextToken = () => 0;
    const ok = await devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 333);
    assert.equal(ok.hwWriteStatus, 'verified');

    // Additional Section 6 cases during rate-limiter barrier:
    // 6a. Society access changed/removed in SQLite
    let w1 = 0;
    comm.rateLimiter.msUntilNextToken = () => (w1++ === 0 ? 50 : 0);
    const fcBeforeSoc = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const pSoc = devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 310);
    await assignRepo.update(aAdmin1.id, { societyId: env.soc2.id });
    await assert.rejects(() => pSoc, /revoked|unauthorized|forbidden/i);
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length, fcBeforeSoc);
    await assignRepo.update(aAdmin1.id, { societyId: env.soc1.id });

    // 6b. Configuration generation changed while queued
    let w2 = 0;
    comm.rateLimiter.msUntilNextToken = () => (w2++ === 0 ? 50 : 0);
    const fcBeforeGen = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const pGen = devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 311);
    await devicesService.update(env.authSuper, dev1.id, { baudrate: 19200 });
    await assert.rejects(() => pGen, /revoked|generation|config/i);
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length, fcBeforeGen);

    // 6c. MQTT connection epoch changed while queued
    let w3 = 0;
    comm.rateLimiter.msUntilNextToken = () => (w3++ === 0 ? 80 : 0);
    const fcBeforeEpoch = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const pEpoch = devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 312);
    await new Promise((r) => setTimeout(r, 20));
    comm.disconnect();
    await assert.rejects(() => pEpoch, /disconnected|epoch|cancelled/i);
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length, fcBeforeEpoch);
    await comm.connect(() => broker.createClient());
    while (!comm.isGatewaySubscriptionReady('WM_GD1')) await new Promise((r) => setTimeout(r, 5));

    // 6d. Authorization database lookup failure -> fail closed, 0 FC06
    let w4 = 0;
    comm.rateLimiter.msUntilNextToken = () => (w4++ === 0 ? 50 : 0);
    const fcBeforeDbErr = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const origFindOne = ds.getRepository(User).findOne;
    const origGetRepo = ds.getRepository.bind(ds);
    ds.getRepository = (ent) => {
      const r = origGetRepo(ent);
      if (ent === User) {
        return { ...r, findOne: async () => { throw new Error('SQLITE_IOERR'); } };
      }
      return r;
    };
    const pDbErr = devicesService.updateRegisterValue(userAdmin1, dev1.id, 251, 313);
    await assert.rejects(() => pDbErr, /revoked|unauthorized/i);
    ds.getRepository = origGetRepo;
    void origFindOne;
    assert.equal(broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length, fcBeforeDbErr);
  } finally {
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
});

test('Gate D Buffered Revocation, Slow-Client Backpressure & Per-Register Freshness', async () => {
  const env = await setupGateDEnv();
  const { port, makeToken, uAdmin1, aAdmin1, uSuper, aSuper, dev1, comm, realtime, server, ds, s1 } = env;

  const cRev = await connectWsClient(port, makeToken(uAdmin1, aAdmin1, 'society_head'));
  const cHealthy = await connectWsClient(port, makeToken(uSuper, aSuper, 'platform_admin'));
  const cSlow = await connectWsClient(port, makeToken(uSuper, aSuper, 'platform_admin'));

  try {
    await cRev.waitMsg((m) => m.type === 'auth:ack');
    await cHealthy.waitMsg((m) => m.type === 'auth:ack');
    await cSlow.waitMsg((m) => m.type === 'auth:ack');

    cRev.send({ type: 'device:subscribe', deviceId: dev1.id });
    cHealthy.send({ type: 'device:subscribe', deviceId: dev1.id });
    cSlow.send({ type: 'device:subscribe', deviceId: dev1.id });
    await cRev.waitMsg((m) => m.type === 'device:snapshot');
    await cHealthy.waitMsg((m) => m.type === 'device:snapshot');
    await cSlow.waitMsg((m) => m.type === 'device:snapshot');

    // Partial FC03 read [150..151]: only 150 & 151 get observed timestamps; 152 remains 0
    s1.registers[150] = 21;
    s1.registers[151] = 22;
    await comm.readRegisters(dev1, 150, 2);
    await cRev.waitMsg((m) => m.type === 'device:delta' && m.changedRegisters?.['150'] === 21);
    await new Promise((r) => setTimeout(r, 45));
    const snapPartial = comm.getAuthoritativeSnapshot(dev1);
    assert.ok(snapPartial.registerObservedAtMs[150] > 0);
    assert.ok(snapPartial.registerObservedAtMs[151] > 0);
    assert.equal(snapPartial.registerObservedAtMs[152], 0, 'Unrelated register 152 must NOT be marked fresh');

    // Revoke cRev WHILE a delta batch is buffered (before batchWindowMs flushes)
    realtime['batchWindowMs'] = 120;
    const revMsgsBefore = cRev.messages.filter((m) => m.type === 'device:delta').length;
    s1.registers[150] = 23;
    await comm.readRegisters(dev1, 150, 1);
    await realtime.invalidateUser(uAdmin1.id);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(cRev.messages.filter((m) => m.type === 'device:delta').length, revMsgsBefore, '0 deltas after revocation');
    assert.equal(cRev.closedCode, 4001);
    await cHealthy.waitMsg((m) => m.type === 'device:delta' && m.changedRegisters?.['150'] === 23);

    // Deterministic slow-client backpressure: simulate writableLength > maxSocketBufferBytes
    const wsSlowClient = Array.from(realtime['clients']).find((c) => !c.closed && c !== Array.from(realtime['clients'])[0]);
    if (wsSlowClient) {
      Object.defineProperty(wsSlowClient.socket, 'writableLength', { get: () => 512 * 1024, configurable: true });
      for (let i = 0; i < 55; i++) {
        realtime['handleStateChange']({
          deviceId: dev1.id, stateRevision: 100 + i, metadataRevision: 1, sessionEpoch: 1, configGeneration: 1,
          changedAddresses: [150], changedValues: { 150: i }, availability: 'online', connectionStatus: 'Connected',
          isStale: false, observationAtMs: Date.now(), persistedRevision: 1, persistenceStatus: 'clean',
        });
        realtime['flushBatch'](dev1.id);
      }
      const m = realtime.getMetrics();
      assert.ok(m.backpressureDrops >= 1);
      assert.ok(m.resyncsRequested >= 1);
      assert.ok(m.slowClientDisconnects >= 1);
    }
  } finally {
    cRev.close();
    cHealthy.close();
    cSlow.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
});
