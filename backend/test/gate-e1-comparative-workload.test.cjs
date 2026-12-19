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
  const hdr = payload.length < 126
    ? Buffer.from([0x81, 0x80 | payload.length])
    : (() => { const b = Buffer.alloc(4); b[0] = 0x81; b[1] = 0x80 | 126; b.writeUInt16BE(payload.length, 2); return b; })();
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([hdr, mask, masked]);
}

function openWs(port, token) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let upgraded = false;
    let rxBuf = Buffer.alloc(0);
    const client = {
      socket,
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
        resolve(client);
      }
    });
    socket.on('error', reject);
  });
}

async function runScenario(viewerCount, durationMs = 10000) {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();
  const dist = await ds.getRepository(Distributor).save({ name: 'Dist Cmp', ownerName: 'Owner', code: 'DCMP' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org Cmp', ownerName: 'Owner', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc Cmp', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower Cmp', societyId: soc.id });
  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: `SAARK_CMP_${viewerCount}`,
  });

  const devRepo = ds.getRepository(Device);
  const broker = new MockMqttBroker();
  const devs = [];
  for (let g = 0; g < 10; g++) {
    const tid = `GW_CMP_${g}`;
    for (let s = 1; s <= 5; s++) {
      const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs: 5 }));
      slave.registers[150] = g * 10 + s;
      devs.push(await devRepo.save({
        towerId: tower.id, name: `CMP-${g}-${s}`, topicDeviceId: tid, slaveAddress: String(s),
        fetchingInterval: 2000, dataAddress: '150', registerCount: 5, baudrate: 9600,
        dataBits: 8, parity: 0, stopBits: 1, autoPolling: true, isEnabled: true,
        connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      }));
    }
  }

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const uSuper = await userRepo.save({ username: 'cmp_sa', email: 'cmp@saark.test', passwordHash: 'x', fullName: 'CMP', isEnabled: true });
  const aSuper = await assignRepo.save({ userId: uSuper.id, role: RoleName.SUPER_ADMIN, isEnabled: true });
  const jwtService = new JwtService({ secret: 'cmp-secret' });
  const tok = jwtService.sign({ sub: uSuper.id, username: uSuper.username, workspace: { portal: 'platform_admin', assignmentId: aSuper.id }, activeAssignment: aSuper, assignments: [aSuper] }, { expiresIn: 3600 });

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  const devicesService = new DevicesService(devRepo, ds.getRepository(Tower), ds.getRepository(Society), ds.getRepository(Organisation), ds.getRepository(Distributor), ds, { log: async () => {} }, comm);
  const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo, ds);
  realtime.onModuleInit();

  const server = http.createServer((_req, res) => res.end('ok'));
  realtime.attachToHttpServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const clients = [];
  try {
    await comm.connect(() => broker.createClient());
    for (let i = 0; i < viewerCount; i++) {
      const c = await openWs(port, tok);
      clients.push(c);
    }
    if (viewerCount > 0) {
      await new Promise((r) => setTimeout(r, 100));
      for (let i = 0; i < clients.length; i++) {
        clients[i].send({ type: 'device:subscribe', deviceId: devs[i % 50].id });
      }
    }
    await new Promise((r) => setTimeout(r, durationMs));
    const sum = comm.getStatusSummary();
    const ws = realtime.getMetrics();
    const mem = process.memoryUsage();
    return {
      viewers: viewerCount,
      reqOut: sum.metrics.reqOut,
      pollsOk: sum.metrics.pollsOk,
      deltasSent: ws.deltasSent,
      heapMB: Number((mem.heapUsed / 1048576).toFixed(1)),
      rssMB: Number((mem.rss / 1048576).toFixed(1)),
    };
  } finally {
    for (const c of clients) c.close();
    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((r) => server.close(r));
    await ds.destroy();
  }
}

test('Gate E1 Section 25: Equivalent 50-device 0-Viewer vs 100-WS-Viewer Comparative Workload', { timeout: 40000 }, async () => {
  const noViewers = await runScenario(0, 10000);
  const withViewers = await runScenario(100, 10000);
  console.log('[Gate E1 Comparative]', JSON.stringify({ noViewers, withViewers }));
  assert.ok(noViewers.pollsOk >= 50);
  assert.ok(withViewers.pollsOk >= 50);
  // 100 WS viewers must NOT inflate MQTT reqOut (allow normal scheduling variance <= 15%)
  assert.ok(withViewers.reqOut <= Math.ceil(noViewers.reqOut * 1.15), `reqOut grew unexpectedly: ${noViewers.reqOut} -> ${withViewers.reqOut}`);
  assert.ok(withViewers.deltasSent > 0);
});
