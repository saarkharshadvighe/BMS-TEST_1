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
process.env.WS_BATCH_MS = '50';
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

function openWs(port, token, pauseReading = false) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let upgraded = false;
    let rxBuf = Buffer.alloc(0);
    let msgCount = 0;
    let closedCode = null;
    const client = {
      socket,
      get msgCount() { return msgCount; },
      get closedCode() { return closedCode; },
      send(obj) { if (!socket.destroyed) socket.write(encodeClientTextFrame(JSON.stringify(obj))); },
      close() { socket.destroy(); },
    };
    socket.on('connect', () => {
      const key = randomBytes(16).toString('base64');
      socket.write(`GET /realtime HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      if (!upgraded) {
        const idx = rxBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        upgraded = true;
        rxBuf = rxBuf.subarray(idx + 4);
        client.send({ type: 'auth', token });
        if (pauseReading) socket.pause();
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
        else if (op === 0x1) msgCount += 1;
      }
    });
    socket.on('error', reject);
  });
}

test('Gate D GC-PENDING-01: 60s Sustained 100-WebSocket-Client & 50-Device (10 Gateways) Workload', { timeout: 95000 }, async () => {
  const DURATION_MS = 60000;
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist WS', ownerName: 'Owner', code: 'DWS' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org WS', ownerName: 'Owner', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc WS', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower WS', societyId: soc.id });
  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GD_60S',
  });

  const devRepo = ds.getRepository(Device);
  const broker = new MockMqttBroker();
  const devs = [];
  const slaves = [];
  let maxBusOverlap = 1;
  const activeTxByBus = new Map();

  for (let g = 0; g < 10; g++) {
    const tid = `GW_WS_${g}`;
    for (let s = 1; s <= 5; s++) {
      const offline = g === 9;
      const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs: 5, offline }));
      slave.registers[150] = g * 10 + s;
      slaves.push(slave);
      const origHandle = slave.handleFrame.bind(slave);
      slave.handleFrame = (topic, buf, pub) => {
        if (!offline && topic.includes('/REQ/') && buf[0] === s) {
          const bus = comm.busByDevice.get(`topic:${tid}`);
          if (bus?.inFlight) {
            const prevTx = activeTxByBus.get(tid);
            if (prevTx && !prevTx.settled && prevTx !== bus.inFlight) maxBusOverlap = Math.max(maxBusOverlap, 2);
            activeTxByBus.set(tid, bus.inFlight);
          }
        }
        return origHandle(topic, buf, pub);
      };
      devs.push(await devRepo.save({
        towerId: tower.id, name: `WS60-${g}-${s}`, topicDeviceId: tid, slaveAddress: String(s),
        fetchingInterval: 2000, dataAddress: '150', registerCount: 5, baudrate: 9600,
        dataBits: 8, parity: 0, stopBits: 1, autoPolling: true, isEnabled: true,
        connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      }));
    }
  }

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const uSuper = await userRepo.save({ username: 'ws_sa', email: 'ws_sa@saark.test', passwordHash: 'x', fullName: 'WS SA', isEnabled: true });
  const aSuper = await assignRepo.save({ userId: uSuper.id, role: RoleName.SUPER_ADMIN, isEnabled: true });
  const uRevoked = await userRepo.save({ username: 'ws_rev', email: 'ws_rev@saark.test', passwordHash: 'x', fullName: 'WS REV', isEnabled: true });
  const aRevoked = await assignRepo.save({ userId: uRevoked.id, role: RoleName.SOCIETY_ADMIN, distributorId: dist.id, organisationId: org.id, societyId: soc.id, isEnabled: true });

  const jwtService = new JwtService({ secret: 'ws-60s-secret' });
  const tokSuper = jwtService.sign({ sub: uSuper.id, username: uSuper.username, workspace: { portal: 'platform_admin', assignmentId: aSuper.id }, activeAssignment: aSuper, assignments: [aSuper] }, { expiresIn: 3600 });
  const tokRevoked = jwtService.sign({ sub: uRevoked.id, username: uRevoked.username, workspace: { portal: 'society_head', assignmentId: aRevoked.id }, activeAssignment: aRevoked, assignments: [aRevoked] }, { expiresIn: 3600 });

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  const devicesService = new DevicesService(devRepo, ds.getRepository(Tower), ds.getRepository(Society), ds.getRepository(Organisation), ds.getRepository(Distributor), ds, { log: async () => {} }, comm);
  const usersService = new UsersService(userRepo, assignRepo, ds, { log: async () => {} });
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo, ds);
  realtime.onModuleInit();

  const server = http.createServer((_req, res) => res.end('ok'));
  realtime.attachToHttpServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const wsClients = [];
  let writesVerified = 0;
  const authSuper = { userId: uSuper.id, username: uSuper.username, email: uSuper.email, fullName: uSuper.fullName, workspace: { portal: 'platform_admin', assignmentId: aSuper.id }, activeAssignment: { id: aSuper.id, role: RoleName.SUPER_ADMIN }, assignments: [{ id: aSuper.id, role: RoleName.SUPER_ADMIN }] };

  try {
    await comm.connect(() => broker.createClient());
    for (let i = 0; i < 100; i++) {
      const tok = i === 99 ? tokRevoked : tokSuper;
      const c = await openWs(port, tok, i === 98); // client 98 is slow, client 99 gets revoked
      wsClients.push(c);
    }
    await new Promise((r) => setTimeout(r, 150));
    for (let i = 0; i < wsClients.length; i++) {
      wsClients[i].send({ type: 'device:subscribe', deviceId: devs[i % 40].id });
      wsClients[i].send({ type: 'device:subscribe', deviceId: devs[(i + 1) % 40].id });
    }

    let seq = 0;
    const mutTimer = setInterval(() => {
      slaves[(seq++ * 3) % 40].registers[150] = (seq % 99) + 1;
    }, 1000);

    const writeTimer = setInterval(async () => {
      try {
        const res = await comm.writeRegister(devs[seq % 40], 251, 200 + (seq % 50), true, { internalSystemReason: 'stress_test' });
        if (res.status === 'verified') writesVerified += 1;
      } catch {}
    }, 3500);

    const midTimer = setTimeout(async () => {
      await usersService.updateStatus(authSuper, uRevoked.id, false);
      comm.disconnect();
      activeTxByBus.clear();
      await comm.connect(() => broker.createClient());
    }, 30000);

    const t0 = Date.now();
    const initialHeapMB = Number((process.memoryUsage().heapUsed / 1048576).toFixed(1));
    let peakHeapMB = initialHeapMB;
    const heapSampler = setInterval(() => {
      const h = Number((process.memoryUsage().heapUsed / 1048576).toFixed(1));
      if (h > peakHeapMB) peakHeapMB = h;
    }, 1000);
    await new Promise((r) => setTimeout(r, DURATION_MS));
    clearInterval(heapSampler);
    clearInterval(mutTimer);
    clearInterval(writeTimer);
    clearTimeout(midTimer);

    const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
    const commSummary = comm.getStatusSummary();
    const wsMetrics = realtime.getMetrics();
    const mem = process.memoryUsage();
    const finalHeapMB = Number((mem.heapUsed / 1048576).toFixed(1));
    const totalClientMsgs = wsClients.reduce((acc, c) => acc + c.msgCount, 0);

    console.log(
      `[Gate D 60s 100-WS] elapsed=${elapsedSec}s wsClients=100 totalMsgs=${totalClientMsgs} snapshots=${wsMetrics.snapshotsSent} deltas=${wsMetrics.deltasSent} metaDeltas=${wsMetrics.metadataDeltasSent} authInvalidations=${wsMetrics.authInvalidations} authQueries=${wsMetrics.authQueryCount} backpressureDrops=${wsMetrics.backpressureDrops} slowDisconnects=${wsMetrics.slowClientDisconnects} resyncs=${wsMetrics.resyncsRequested} pollsOk=${commSummary.metrics.pollsOk} persistOk=${commSummary.metrics.persistenceSuccesses} persistFail=${commSummary.metrics.persistenceFailures} dirty=${commSummary.metrics.dirtyDevices} writesVerified=${writesVerified} maxBusOverlap=${maxBusOverlap} initialHeapMB=${initialHeapMB} peakHeapMB=${peakHeapMB} finalHeapMB=${finalHeapMB} rssMB=${(mem.rss / 1048576).toFixed(1)}`,
    );

    assert.equal(wsClients[99].closedCode, 4001);
    assert.equal(maxBusOverlap, 1);
    assert.ok(wsMetrics.snapshotsSent >= 198);
    assert.ok(wsMetrics.deltasSent >= 500);
    assert.ok(commSummary.metrics.pollsOk >= 100);
    assert.ok(writesVerified >= 5);
  } finally {
    for (const c of wsClients) c.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
    const afterCleanup = realtime.getMetrics();
    assert.equal(afterCleanup.connectedClients, 0);
    assert.equal(afterCleanup.activeDeviceRooms, 0);
    assert.equal(afterCleanup.pendingDeltaBatches, 0);
  }
});
