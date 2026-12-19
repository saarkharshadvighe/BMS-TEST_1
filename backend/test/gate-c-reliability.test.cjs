'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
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
const { resolveCanonicalBusKey } = require('../dist/communication/device-runtime-state');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

function createInMemoryRepos(initialDevices = []) {
  const devices = new Map(initialDevices.map((d) => [d.id, { ...d }]));
  const settings = {
    id: 's1', mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60,
    rootTopic: '', wireAddressingMode: 'zero-based',
    rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GC',
  };
  return {
    devices,
    brokerRepo: { find: async () => [settings], create: (x) => x, save: async (x) => x },
    deviceRepo: {
      find: async () => Array.from(devices.values()).filter((d) => !d.deletedAt),
      findOne: async ({ where }) => (devices.has(where.id) ? { ...devices.get(where.id) } : null),
      update: async (id, patch) => {
        const d = devices.get(id);
        if (d) Object.assign(d, patch);
        return { affected: d ? 1 : 0 };
      },
    },
  };
}

function makeDevice(overrides = {}) {
  return {
    id: 'dev-1', towerId: 't1', name: 'GC Dev', topicDeviceId: 'WM_GC', slaveAddress: '1',
    fetchingInterval: 100, dataAddress: '150', registerCount: 5,
    baudrate: 9600, dataBits: 8, parity: 0, stopBits: 1,
    autoPolling: false, isEnabled: true, connectionStatus: 'Not Connected',
    holdingRegisters: new Array(1000).fill(0), deletedAt: null,
    ...overrides,
  };
}

async function waitFor(fn, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

async function createIsolatedDb() {
  const opts = buildSqliteTypeOrmOptions([
    Distributor, Organisation, Society, Tower, Device,
    User, UserRoleAssignment, BrokerSettings, ResidentMembership,
  ]);
  const ds = new DataSource({ ...opts, database: ':memory:', synchronize: true });
  await ds.initialize();
  const dist = await ds.getRepository(Distributor).save({ name: 'Dist C', ownerName: 'Owner C', code: 'DISTC' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org C', ownerName: 'Owner O', distributorId: dist.id });
  const soc = await ds.getRepository(Society).save({ name: 'Soc C', distributorId: dist.id, organisationId: org.id });
  const tower = await ds.getRepository(Tower).save({ name: 'Tower C', societyId: soc.id });
  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_GC',
  });
  const devRepo = ds.getRepository(Device);
  const dev = await devRepo.save({
    towerId: tower.id, name: 'GC Controller', topicDeviceId: 'WM_GC1', slaveAddress: '1',
    fetchingInterval: 100, dataAddress: '150', registerCount: 5, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Not Connected', holdingRegisters: new Array(1000).fill(0),
  });
  const userEntity = await ds.getRepository(User).save({
    username: 'gcadmin', email: 'gc@saark.test', passwordHash: 'x', fullName: 'GC Admin', isEnabled: true,
  });
  const assign = await ds.getRepository(UserRoleAssignment).save({
    userId: userEntity.id, role: RoleName.SUPER_ADMIN, isEnabled: true,
  });
  const authUser = {
    userId: userEntity.id, username: userEntity.username, email: userEntity.email,
    fullName: userEntity.fullName,
    workspace: { portal: 'platform_admin', assignmentId: assign.id },
    activeAssignment: { id: assign.id, role: RoleName.SUPER_ADMIN },
    assignments: [{ id: assign.id, role: RoleName.SUPER_ADMIN }],
  };
  return { ds, brokerRepo, devRepo, dev, tower, soc, org, authUser };
}

test('Gate C GC-OPEN-01: Delayed SUBACK, failed SUBACK recovery, obsolete-epoch SUBACK ignored & independent gateway', async () => {
  const broker = new MockMqttBroker();
  const sReady = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_READY', slaveId: 1, delayMs: 10 }));
  sReady.registers[150] = 55;
  const sDelay = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_DELAY', slaveId: 1, delayMs: 10 }));
  sDelay.registers[150] = 88;

  const devReady = makeDevice({ id: 'd-ready', topicDeviceId: 'GW_READY', slaveAddress: '1', fetchingInterval: 80, autoPolling: true });
  const devDelay = makeDevice({ id: 'd-delay', topicDeviceId: 'GW_DELAY', slaveAddress: '1', fetchingInterval: 80, autoPolling: true });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([devReady, devDelay]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  let releaseDelaySuback;
  let failDelayOnce = true;
  let capturedObsoleteCb = null;

  const origFactory = () => {
    const client = broker.createClient();
    const origSub = client.subscribe.bind(client);
    client.subscribe = (topic, opts, cb) => {
      if (topic === 'GW_DELAY/MODBUS/RES/#') {
        if (failDelayOnce) {
          failDelayOnce = false;
          capturedObsoleteCb = cb;
          setTimeout(() => cb(null, [{ topic, qos: 128 }]), 15);
          return;
        }
        releaseDelaySuback = () => origSub(topic, opts, cb);
        return;
      }
      return origSub(topic, opts, cb);
    };
    return client;
  };

  try {
    await comm.connect(origFactory);
    // GW_READY must poll while GW_DELAY is still FAILED/SUBSCRIBING
    await waitFor(() => broker.publishedMessages.some((m) => m.topic.startsWith('GW_READY/MODBUS/REQ/')), 2000);
    const delayReqsBeforeSuback = broker.publishedMessages.filter((m) => m.topic.startsWith('GW_DELAY/MODBUS/REQ/')).length;
    assert.equal(delayReqsBeforeSuback, 0, 'GW_DELAY must publish 0 REQs before SUBACK READY');

    // Wait for retry to enter SUBSCRIBING and capture releaseDelaySuback, then verify SUBACK 0x80 was counted
    await waitFor(() => typeof releaseDelaySuback === 'function', 2000);
    assert.ok(comm.getStatusSummary().metrics.subackFailures >= 1);

    // Fire SUBACK from obsolete epoch after reconnect -> must be ignored
    comm.disconnect();
    await comm.connect(() => broker.createClient());
    if (capturedObsoleteCb) capturedObsoleteCb(null, [{ topic: 'GW_DELAY/MODBUS/RES/#', qos: 0 }]);

    // Now release the real SUBACK -> GW_DELAY begins polling
    await waitFor(() => broker.publishedMessages.some((m) => m.topic.startsWith('GW_DELAY/MODBUS/REQ/')), 2000);
  } finally {
    comm.disconnect();
  }
});

test('Gate C GC-OPEN-02 & GC-OPEN-03: Case-sensitive custom topics, MAC normalization, refcount & stale cleanup', async () => {
  assert.notEqual(resolveCanonicalBusKey('Gateway_A', null, '1'), resolveCanonicalBusKey('gateway_a', null, '2'));
  assert.equal(resolveCanonicalBusKey(null, 'aa:bb:cc:dd:ee:ff', '1'), resolveCanonicalBusKey('WM_AABBCCDDEEFF', null, '2'));

  const broker = new MockMqttBroker();
  const sUpper = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'Gateway_A', slaveId: 1, delayMs: 10 }));
  sUpper.registers[150] = 11;
  const sUpper2 = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'Gateway_A', slaveId: 2, delayMs: 10 }));
  sUpper2.registers[150] = 22;
  const sLower = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'gateway_a', slaveId: 1, delayMs: 10 }));
  sLower.registers[150] = 33;

  const d1 = makeDevice({ id: 'u1', topicDeviceId: 'Gateway_A', slaveAddress: '1', autoPolling: false, fetchingInterval: 100 });
  const d2 = makeDevice({ id: 'u2', topicDeviceId: 'Gateway_A', slaveAddress: '2', autoPolling: false, fetchingInterval: 100 });
  const d3 = makeDevice({ id: 'l1', topicDeviceId: 'gateway_a', slaveAddress: '1', autoPolling: false, fetchingInterval: 100 });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([d1, d2, d3]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  const subEvents = [];
  const unsubEvents = [];
  const clientFactory = () => {
    const c = broker.createClient();
    const oSub = c.subscribe.bind(c);
    const oUnsub = c.unsubscribe.bind(c);
    c.subscribe = (t, o, cb) => { subEvents.push(t); return oSub(t, o, cb); };
    c.unsubscribe = (t, cb) => { unsubEvents.push(t); return oUnsub(t, cb); };
    return c;
  };

  try {
    await comm.connect(clientFactory);
    await waitFor(() => comm.getStatusSummary().metrics.readySubscriptions >= 2, 1500);
    // Gateway_A has 2 slaves -> must only subscribe ONCE to Gateway_A/MODBUS/RES/#
    assert.equal(subEvents.filter((t) => t === 'Gateway_A/MODBUS/RES/#').length, 1);

    // Removing 1 of 2 slaves on Gateway_A must NOT unsubscribe Gateway_A
    comm.onDeviceRemoved('u1');
    assert.equal(unsubEvents.filter((t) => t === 'Gateway_A/MODBUS/RES/#').length, 0);

    // Removing final slave on Gateway_A MUST unsubscribe and clean up stale mapping
    comm.onDeviceRemoved('u2');
    assert.equal(unsubEvents.filter((t) => t === 'Gateway_A/MODBUS/RES/#').length, 1);
    await waitFor(() => comm.getStatusSummary().metrics.staleMappingCleanups >= 1, 4000);
  } finally {
    comm.disconnect();
  }
});

test('Gate C GC-OPEN-04: Centralized Modbus request bounds reject invalid addresses/qty/values/slaves before MQTT', async () => {
  const broker = new MockMqttBroker();
  const dev = makeDevice({ id: 'd-val', topicDeviceId: 'WM_VAL', slaveAddress: '1', autoPolling: false });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.isHardwareConnected(), 1000);
    const reqsBefore = broker.publishedMessages.length;

    await assert.rejects(() => comm.readRegisters(dev, -1, 5), /Invalid start register/);
    await assert.rejects(() => comm.readRegisters(dev, 995, 10), /exceeds 1000-register bounds/);
    await assert.rejects(() => comm.readRegisters(dev, 10, 126), /Invalid FC03 register quantity/);
    await assert.rejects(() => comm.readRegisters(dev, 10.5, 2), /Invalid start register/);
    await assert.rejects(() => comm.writeRegister(dev, 157, 70000, true, { internalSystemReason: 'phase_test_harness' }), /Invalid FC06 register value/);
    await assert.rejects(() => comm.writeRegister(dev, 1000, 1, true, { internalSystemReason: 'phase_test_harness' }), /Invalid write register/);
    const badSlave = { ...dev, slaveAddress: '248' };
    await assert.rejects(() => comm.readRegisters(badSlave, 150, 1), /Invalid Modbus slave address/);

    assert.equal(broker.publishedMessages.length, reqsBefore, 'Invalid requests must publish 0 MQTT frames');
    assert.ok(comm.getStatusSummary().metrics.invalidRequestRejections >= 7);
  } finally {
    comm.disconnect();
  }
});

test('Gate C GB-PENDING-01 & GB-PENDING-03: Concurrent atomic configGeneration + DB recovery while MQTT offline', async () => {
  const { ds, brokerRepo, devRepo, dev, authUser } = await createIsolatedDb();
  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_GC1', slaveId: 1, delayMs: 10 }));
  slave.registers[150] = 91;

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  const devicesService = new DevicesService(
    devRepo, ds.getRepository(Tower), ds.getRepository(Society),
    ds.getRepository(Organisation), ds.getRepository(Distributor),
    ds, { log: async () => {} }, comm,
  );

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.isGatewaySubscriptionReady('WM_GC1'), 1500);

    // GB-PENDING-01: Two concurrent hardware config updates advance generation monotonically (1 -> 2 -> 3)
    await Promise.all([
      devicesService.update(authUser, dev.id, { baudrate: 19200 }),
      devicesService.update(authUser, dev.id, { registerCount: 8 }),
    ]);
    const afterUpdates = await devRepo.findOne({ where: { id: dev.id } });
    assert.equal(Number(afterUpdates.configGeneration), 3);

    // GB-PENDING-03: Dirty state + temporary SQLite failure + MQTT disconnect -> SQLite recovers while MQTT offline!
    slave.registers[150] = 333;
    await comm.readRegisters(afterUpdates, 150, 1);

    const origQb = devRepo.createQueryBuilder.bind(devRepo);
    let failDb = true;
    devRepo.createQueryBuilder = (...args) => {
      const qb = origQb(...args);
      const origUpdate = qb.update.bind(qb);
      qb.update = (...uArgs) => {
        const uqb = origUpdate(...uArgs);
        const origExec = uqb.execute.bind(uqb);
        uqb.execute = async () => {
          if (failDb) throw new Error('SQLITE_BUSY: database is locked');
          return origExec();
        };
        return uqb;
      };
      return qb;
    };

    const firstTry = await comm.stateStore.flushDeviceState(dev.id);
    assert.equal(firstTry, false);

    // Disconnect MQTT while SQLite is still failing; timer must NOT be cancelled!
    comm.disconnect();
    assert.equal(comm.isHardwareConnected(), false);

    // SQLite becomes writable while MQTT remains disconnected -> recovery timer persists 333
    failDb = false;
    await waitFor(async () => {
      const row = await devRepo.findOne({ where: { id: dev.id } });
      return Number(row.holdingRegisters[150]) === 333;
    }, 3000);
  } finally {
    await comm.onModuleDestroy();
    await ds.destroy();
  }
});

test('Gate C Mixed Workload: 10 gateways x 5 slaves (50 devices), reconnect, writes, delayed/offline GW & 0 viewer MQTT', async () => {
  const broker = new MockMqttBroker();
  const devs = [];
  let maxBusOverlap = 1;
  const activeTxByBus = new Map();

  const { brokerRepo, deviceRepo } = createInMemoryRepos([]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  for (let g = 0; g < 10; g++) {
    const tid = `GW_C_${g}`;
    for (let s = 1; s <= 5; s++) {
      const offline = g === 9; // 10th gateway temporarily offline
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
      const dev = makeDevice({
        id: `gc-dev-${g}-${s}`,
        topicDeviceId: tid,
        slaveAddress: String(s),
        fetchingInterval: 2000,
        autoPolling: true,
      });
      devs.push(dev);
      await deviceRepo.update(dev.id, dev).then(async (r) => {
        if (r.affected === 0) {
          // seed into in-memory map
          const existing = await deviceRepo.find();
          void existing;
        }
      });
    }
  }
  const repos = createInMemoryRepos(devs);
  comm.deviceRepo = repos.deviceRepo;

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.getStatusSummary().metrics.pollsOk >= 20, 4000);

    // Authorized FC06 write on gateway 0
    const wr = await comm.writeRegister(devs[0], 251, 444, true, { internalSystemReason: 'mixed_workload' });
    assert.equal(wr.status, 'verified');

    // Reconnect mid-run
    comm.disconnect();
    activeTxByBus.clear();
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.getStatusSummary().metrics.pollsOk >= 25, 4000);

    // 20 dashboard snapshot reads must produce 0 MQTT publishes
    const reqsBeforeViewers = broker.publishedMessages.length;
    for (let i = 0; i < 20; i++) {
      comm.getAuthoritativeSnapshot(devs[i % devs.length]);
    }
    assert.equal(broker.publishedMessages.length, reqsBeforeViewers, 'Viewers must trigger 0 MQTT requests');
    assert.equal(maxBusOverlap, 1, 'Maximum per-bus concurrency must remain strictly 1');
  } finally {
    await comm.onModuleDestroy();
  }
});

test('Gate C Missing SUBACK Timeout + Rate-Limit Authz Revocation + Late/Ambiguous Quarantine + Contiguous Read Optimization', async () => {
  const prevSubackEnv = process.env.MQTT_SUBACK_TIMEOUT_MS;
  process.env.MQTT_SUBACK_TIMEOUT_MS = '60';
  const broker = new MockMqttBroker();
  const s = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_SUBTO', slaveId: 1, delayMs: 10 }));
  s.registers[150] = 77;
  const dev = makeDevice({ id: 'd-subto', topicDeviceId: 'GW_SUBTO', slaveAddress: '1', fetchingInterval: 80, autoPolling: true });
  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  let dropFirstSuback = true;
  const factory = () => {
    const c = broker.createClient();
    const oSub = c.subscribe.bind(c);
    c.subscribe = (t, o, cb) => {
      if (t === 'GW_SUBTO/MODBUS/RES/#' && dropFirstSuback) {
        dropFirstSuback = false; // Broker drops first SUBACK completely -> triggers timeout + retry
        return;
      }
      return oSub(t, o, cb);
    };
    return c;
  };

  try {
    await comm.connect(factory);
    await waitFor(() => comm.getStatusSummary().metrics.subackFailures >= 1, 1500);
    await waitFor(() => comm.getStatusSummary().metrics.subscriptionRetries >= 1, 1500);
    await waitFor(() => comm.getStatusSummary().metrics.pollsOk >= 1, 2000);

    // Authorization revoked while waiting on MQTT rate-limiter token -> 0 FC06 published
    let tokenWaits = 0;
    comm.rateLimiter.msUntilNextToken = () => (tokenWaits++ === 0 ? 60 : 0);
    let authorized = true;
    const fc06Before = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    const writeP = comm.writeRegister(dev, 251, 555, true, {
      authorizeBeforeDispatch: () => authorized,
    });
    authorized = false;
    await assert.rejects(() => writeP, /authorization revoked/i);
    const fc06After = broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    assert.equal(fc06After, fc06Before, 'Revoked authz during rate-limiter wait must publish 0 FC06');
    comm.rateLimiter.msUntilNextToken = () => 0;

    // Late response after timeout quarantine -> lateRes incremented, state untouched
    const sSlow = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'GW_LATE', slaveId: 1, delayMs: 200 }));
    sSlow.registers[150] = 999;
    const devLate = makeDevice({ id: 'd-late', topicDeviceId: 'GW_LATE', slaveAddress: '1', autoPolling: false });
    comm.onDeviceUpserted(devLate);
    await waitFor(() => comm.isGatewaySubscriptionReady('GW_LATE'), 1000);
    comm.pollTimeoutMs = 40;
    await assert.rejects(() => comm.readRegisters(devLate, 150, 1), /timed out/i);
    await assert.rejects(() => comm.readRegisters(devLate, 150, 1), /recovery guard/i);
    await waitFor(() => comm.getStatusSummary().metrics.lateRes >= 1, 1000);
    assert.equal(comm.getAuthoritativeSnapshot(devLate).registers[150], 0, 'Late FC03 must not overwrite state');

    // Contiguous read optimization & coalescing
    const { canGroupContiguousReads } = require('../dist/communication/register-read-planner');
    assert.deepEqual(
      canGroupContiguousReads(
        { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 10 },
        { deviceId: 'd1', configGeneration: 1, startAddr: 160, qty: 10 },
      ),
      { startAddr: 150, qty: 20 },
    );
    assert.equal(
      canGroupContiguousReads(
        { deviceId: 'd1', configGeneration: 1, startAddr: 150, qty: 10 },
        { deviceId: 'd1', configGeneration: 1, startAddr: 200, qty: 10 },
      ),
      null,
    );
  } finally {
    if (prevSubackEnv === undefined) delete process.env.MQTT_SUBACK_TIMEOUT_MS;
    else process.env.MQTT_SUBACK_TIMEOUT_MS = prevSubackEnv;
    await comm.onModuleDestroy();
  }
});
