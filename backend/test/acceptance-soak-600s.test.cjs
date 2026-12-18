// Acceptance Gate Section 3: 10-Minute (600-Second) Isolated Soak Test
// Temporary file-backed SQLite + 50 passive devices + 25 real WS clients + periodic resource snapshots + drain check
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_MAX_PUBLISH_RPS = '30';
process.env.MQTT_PUBLISH_BURST = '10';

const RUN_SOAK = process.env.RUN_SOAK_600S === 'true';

require('reflect-metadata');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { monitorEventLoopDelay } = require('node:perf_hooks');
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
          waitFor(pred, timeoutMs = 4000) {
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

test('Section 3 Soak Test (600s): file-backed SQLite + 50 passive devices + 25 WS clients + drain', { skip: !RUN_SOAK }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saark-soak-600s-'));
  const dbFile = path.join(tmpDir, 'soak.sqlite');
  process.env.SQLITE_DB_PATH = dbFile;

  const ds = new DataSource({
    type: 'sqlite',
    database: dbFile,
    entities: [Distributor, Organisation, Builder, Society, Tower, Device, BrokerSettings],
    synchronize: true,
  });
  await ds.initialize();

  const loopMonitor = monitorEventLoopDelay({ resolution: 20 });
  loopMonitor.enable();

  const broker = new MockMqttBroker();
  const savedDevices = [];
  try {
    const dist = await ds.getRepository(Distributor).save({ name: 'Soak Dist', ownerName: 'Owner' });
    const org = await ds.getRepository(Organisation).save({ name: 'Soak Org', distributorId: dist.id });
    const soc = await ds.getRepository(Society).save({ name: 'Soak Soc', distributorId: dist.id, organisationId: org.id });
    const towers = [];
    for (let t = 0; t < 5; t++) {
      towers.push(await ds.getRepository(Tower).save({ name: `Tower-${t}`, societyId: soc.id }));
    }
    const brokerRepo = ds.getRepository(BrokerSettings);
    await brokerRepo.save({
      mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
      wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_SOAK',
    });

    const devRepo = ds.getRepository(Device);
    for (let i = 0; i < 50; i++) {
      const tid = `GW_SOAK_${i}`;
      const offline = i % 15 === 14;
      const slave = new PassiveModbusSlave({ topicDeviceId: tid, slaveId: 1, delayMs: i % 10 === 0 ? 35 : 5, offline });
      slave.registers[150] = 200 + i;
      broker.addSlave(slave);
      const saved = await devRepo.save({
        towerId: towers[i % 5].id, name: `Soak-${i}`, topicDeviceId: tid, slaveAddress: '1',
        fetchingInterval: 1000, dataAddress: '150', registerCount: 10, baudrate: 9600,
        dataBits: 8, parity: 0, stopBits: 1, autoPolling: true, isEnabled: true,
        connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      });
      savedDevices.push(saved);
    }

    const comm = new CommunicationService(brokerRepo, devRepo);
    const jwtService = new JwtService({ secret: 'soak-secret' });
    const userRepo = { findOne: async () => ({ id: 'u1', username: 'u1', email: 'u1@s', fullName: 'U1', isEnabled: true, deletedAt: null }) };
    const devicesService = {
      findOne: async (_u, id) => savedDevices.find((d) => d.id === id),
      findAll: async (_u, towerId) => savedDevices.filter((d) => !towerId || d.towerId === towerId),
    };
    const realtime = new RealtimeService(comm, devicesService, jwtService, userRepo);

    process.env.MQTT_HOST = '127.0.0.1';
    await comm.connect(() => broker.createClient());
    await new Promise((r) => setTimeout(r, 50));
    realtime.onModuleInit();

    const server = http.createServer();
    realtime.attachToHttpServer(server);
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const port = server.address().port;

    const viewers = [];
    const token = jwtService.sign({ sub: 'u1', username: 'u1' });
    for (let v = 0; v < 25; v++) {
      const c = await connectWs(port);
      c.sendJson({ type: 'auth', token });
      await c.waitFor((m) => m.type === 'auth:ack');
      c.sendJson({ type: 'scope:subscribe', towerId: towers[v % 5].id });
      await c.waitFor((m) => m.type === 'device:snapshot');
      viewers.push(c);
    }

    let writesOk = 0;
    let seq = 0;
    const writeTimer = setInterval(async () => {
      const idx = (seq++ * 3) % 50;
      if (idx % 15 === 14) return;
      try {
        await comm.writeRegister(savedDevices[idx], 180, (seq % 2) + 1, true, { internalSystemReason: 'stress_test' });
        writesOk++;
      } catch {}
    }, 2000);

    const simTimer = setInterval(() => {
      for (const s of broker.slaves) {
        if (!s.offline) s.registers[155] = (s.registers[155] + 1) % 100;
      }
    }, 2000);

    const snapshots = [];
    const startMs = Date.now();
    for (let m = 1; m <= 10; m++) {
      await new Promise((r) => setTimeout(r, 60000));
      const mem = process.memoryUsage();
      const rt = realtime.getMetrics();
      const st = comm.getStatusSummary().metrics;
      const snap = {
        min: m,
        rssMb: Number((mem.rss / 1048576).toFixed(1)),
        heapMb: Number((mem.heapUsed / 1048576).toFixed(1)),
        loopP99Ms: Number((loopMonitor.percentile(99) / 1e6).toFixed(2)),
        reqOut: st.reqOut,
        timeouts: st.pollsTimeout,
        writesOk,
        dirty: st.dirtyDevices ?? 0,
        wsClients: rt.connectedClients,
        deltas: rt.deltasSent,
      };
      snapshots.push(snap);
      console.log(`[Soak ${m}/10 min] ${JSON.stringify(snap)}`);
    }

    clearInterval(writeTimer);
    clearInterval(simTimer);

    // Disconnect WS clients and verify clean drain toward baseline
    for (const v of viewers) v.close();
    await new Promise((r) => setTimeout(r, 2000));
    const postDrain = realtime.getMetrics();
    console.log(`[Soak Post-Drain] wsClients=${postDrain.connectedClients}, rooms=${postDrain.activeDeviceRooms}, batches=${postDrain.pendingDeltaBatches}`);
    assert.equal(postDrain.connectedClients, 0);
    assert.equal(postDrain.activeDeviceRooms, 0);
    assert.equal(postDrain.pendingDeltaBatches, 0);
    assert.ok(writesOk >= 200, `Expected >=200 verified writes over 600s, got ${writesOk}`);
    assert.ok(snapshots[9].heapMb < snapshots[0].heapMb + 60, 'Heap growth over 10m exceeded 60MB bound');

    realtime.onModuleDestroy();
    await comm.onModuleDestroy();
    await new Promise((res) => server.close(res));
  } finally {
    loopMonitor.disable();
    try { if (ds.isInitialized) await ds.destroy(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
