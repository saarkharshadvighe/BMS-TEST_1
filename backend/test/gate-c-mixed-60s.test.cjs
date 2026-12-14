'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { CommunicationService } = require('../dist/communication/communication.service');
const { Device } = require('../dist/devices/entities/device.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { buildSqliteTypeOrmOptions } = require('../dist/database/sqlite-config');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

test('Gate C 60s Sustained 50-Device (10 Gateways x 5 Slaves) Mixed Workload', { timeout: 90000 }, async () => {
  const DURATION_MS = 60000;
  const opts = buildSqliteTypeOrmOptions([Distributor, Organisation, Society, Tower, Device, BrokerSettings]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist 60s', ownerName: 'Owner', code: 'D60' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org 60s', ownerName: 'Owner', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc 60s', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower 60s', societyId: soc.id });
  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GC_60S',
  });

  const devRepo = ds.getRepository(Device);
  const broker = new MockMqttBroker();
  const devs = [];
  let maxBusOverlap = 1;
  const activeTxByBus = new Map();

  for (let g = 0; g < 10; g++) {
    const tid = `GW_60S_${g}`;
    for (let s = 1; s <= 5; s++) {
      const offline = g === 9;
      const delayMs = g === 8 ? 35 : 5;
      const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: tid, slaveId: s, delayMs, offline }));
      slave.registers[150] = g * 10 + s;
      const origHandle = slave.handleFrame.bind(slave);
      slave.handleFrame = (topic, buf, pub) => {
        if (!offline && topic.includes('/REQ/') && buf[0] === s) {
          const bus = comm.busByDevice.get(`topic:${tid}`);
          if (bus?.inFlight) {
            const prevTx = activeTxByBus.get(tid);
            if (prevTx && !prevTx.settled && prevTx !== bus.inFlight) {
              maxBusOverlap = Math.max(maxBusOverlap, 2);
            }
            activeTxByBus.set(tid, bus.inFlight);
          }
        }
        return origHandle(topic, buf, pub);
      };
      const saved = await devRepo.save({
        towerId: tower.id, name: `GC60-${g}-${s}`, topicDeviceId: tid, slaveAddress: String(s),
        fetchingInterval: 2000, dataAddress: '150', registerCount: 5, baudrate: 9600,
        dataBits: 8, parity: 0, stopBits: 1, autoPolling: true, isEnabled: true,
        connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
      });
      devs.push(saved);
    }
  }

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  let writesVerified = 0;
  let viewerMqtt = 0;
  const t0 = Date.now();

  try {
    await comm.connect(() => broker.createClient());
    let writeSeq = 0;
    const writeTimer = setInterval(async () => {
      const target = devs[(writeSeq++ * 5) % 40]; // online gateways 0..7
      try {
        const res = await comm.writeRegister(target, 251, 100 + (writeSeq % 50), true, { internalSystemReason: 'stress_test' });
        if (res.status === 'verified') writesVerified += 1;
      } catch {}
    }, 3000);

    const viewerTimer = setInterval(() => {
      const before = broker.publishedMessages.length;
      for (let v = 0; v < 20; v++) {
        comm.getAuthoritativeSnapshot(devs[v % devs.length]);
      }
      viewerMqtt += broker.publishedMessages.length - before;
    }, 2000);

    // Mid-run reconnect at 30s
    const reconnectTimer = setTimeout(async () => {
      comm.disconnect();
      activeTxByBus.clear();
      await comm.connect(() => broker.createClient());
    }, 30000);

    await new Promise((r) => setTimeout(r, DURATION_MS));
    clearInterval(writeTimer);
    clearInterval(viewerTimer);
    clearTimeout(reconnectTimer);

    const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
    const summary = comm.getStatusSummary();
    const mem = process.memoryUsage();
    console.log(
      `[Gate C 60s Mixed] elapsed=${elapsedSec}s reqOut=${summary.metrics.reqOut} pollsOk=${summary.metrics.pollsOk} timeouts=${summary.metrics.pollsTimeout} lateRes=${summary.metrics.lateRes} writesVerified=${writesVerified} rateLimited=${summary.metrics.rateLimited} maxBusOverlap=${maxBusOverlap} viewerMqtt=${viewerMqtt} heapMB=${(mem.heapUsed / 1048576).toFixed(1)} rssMB=${(mem.rss / 1048576).toFixed(1)}`,
    );

    assert.equal(maxBusOverlap, 1);
    assert.equal(viewerMqtt, 0);
    assert.ok(summary.metrics.pollsOk >= 100, `Expected >=100 pollsOk, got ${summary.metrics.pollsOk}`);
    assert.ok(writesVerified >= 5, `Expected >=5 verified writes, got ${writesVerified}`);
  } finally {
    await comm.onModuleDestroy();
    await ds.destroy();
  }
});
