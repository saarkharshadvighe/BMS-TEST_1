require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.MQTT_HOST = '127.0.0.1';
process.env.SQLITE_DB_PATH = ':memory:';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { RoleName } = require('../dist/common/enums/role.enum');
const {
  resolveEffectiveDeviceTiming,
} = require('../dist/communication/device-timing.helper');

function waitFor(fn, timeoutMs = 4000, intervalMs = 15) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (fn()) return resolve(true);
      if (Date.now() - start >= timeoutMs) {
        return reject(new Error(`waitFor timed out after ${timeoutMs}ms`));
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

function makeDevice(overrides = {}) {
  return {
    id: overrides.id || 'dev-1',
    name: overrides.name || 'Dev 1',
    towerId: overrides.towerId || 'tower-1',
    macAddress: overrides.macAddress || 'SE-2026120105',
    topicDeviceId: overrides.topicDeviceId || 'SE-2026120105',
    slaveAddress: String(overrides.slaveAddress ?? '1'),
    baudrate: 9600,
    dataBits: 8,
    parity: 0,
    stopBits: 1,
    dataAddress: String(overrides.dataAddress ?? '150'),
    registerCount: overrides.registerCount ?? 10,
    fetchingInterval: overrides.fetchingInterval ?? 200,
    autoPolling: overrides.autoPolling ?? false,
    isEnabled: overrides.isEnabled !== undefined ? overrides.isEnabled : true,
    configGeneration: 1,
    persistenceRevision: 0,
    pollResponseTimeoutMs: overrides.pollResponseTimeoutMs ?? null,
    lateResponseGraceMs: overrides.lateResponseGraceMs ?? null,
    manualReadTimeoutMs: overrides.manualReadTimeoutMs ?? null,
    writeAckTimeoutMs: overrides.writeAckTimeoutMs ?? null,
    writeVerificationTimeoutMs: overrides.writeVerificationTimeoutMs ?? null,
    offlineFailureThreshold: overrides.offlineFailureThreshold ?? null,
    offlineRecoveryIntervalMs: overrides.offlineRecoveryIntervalMs ?? null,
    maxOfflineRecoveryIntervalMs: overrides.maxOfflineRecoveryIntervalMs ?? null,
    dataStaleAfterMs: overrides.dataStaleAfterMs ?? null,
    sensorSlots: overrides.sensorSlots ?? [
      {
        slotNumber: 1,
        connected: true,
        sensorType: 'Ultrasonic',
        tankName: 'Tank 1',
        capacityLiters: 5000,
        settings: {
          tankHeightCm: 300,
          lowerLevel: 20,
          upperLevel: 90,
          sensorToTankHeightCm: 20,
          relayControlMode: 0,
          sensorTypeCode: 1,
          sensorMaxLimitCm: 500,
        },
      },
    ],
    holdingRegisters: new Array(1000).fill(0),
    customRegisterBank: [],
    deletedAt: null,
  };
}

function createInMemoryRepos(devices) {
  const store = [...devices];
  const brokerRepo = {
    find: async () => [
      {
        id: 'bs-1',
        mqttHost: '127.0.0.1',
        mqttPort: 1884,
        keepAliveSeconds: 60,
        rootTopic: '',
        wireAddressingMode: 'zero-based',
        reqTopicFormat: 'full',
        rawModbusDiagEnabled: false,
        rawModbusTopicFilter: '+/MODBUS/#',
        clientId: 'SAARK_SCALABLE_TEST',
      },
    ],
    create: (x) => x,
    save: async (x) => x,
  };
  const deviceRepo = {
    find: async () => store.filter((d) => !d.deletedAt),
    findOne: async ({ where } = {}) =>
      store.find((d) => !d.deletedAt && (!where?.id || d.id === where.id)) || null,
    update: async (id, patch) => {
      const idx = store.findIndex((d) => d.id === id);
      if (idx >= 0) store[idx] = { ...store[idx], ...patch };
      return { affected: idx >= 0 ? 1 : 0 };
    },
    save: async (d) => {
      const idx = store.findIndex((x) => x.id === d.id);
      if (idx >= 0) store[idx] = d;
      else store.push(d);
      return d;
    },
  };
  return { brokerRepo, deviceRepo, store };
}

test('Per-Slave timing inheritance, late-grace acceptance, and hard timeout', async () => {
  const effDefault = resolveEffectiveDeviceTiming({}, undefined, {
    pollResponseTimeoutMs: 6000,
    lateResponseGraceMs: 2000,
    writeAckTimeoutMs: 6000,
    writeVerificationTimeoutMs: 6000,
  });
  assert.equal(effDefault.pollResponseTimeoutMs, 6000);
  assert.equal(effDefault.lateResponseGraceMs, 2000);
  assert.equal(effDefault.hardResponseDeadlineMs, 8000);

  const broker = new MockMqttBroker();
  // Slave 1 responds at 120ms (within 80ms read timeout + 120ms late grace = 200ms)
  const s1 = broker.addSlave(
    new PassiveModbusSlave({ topicDeviceId: 'GW_SCALE', slaveId: 1, delayMs: 120 }),
  );
  s1.registers[155] = 42;
  // Slave 2 never responds -> hard timeout after 80ms + 60ms = 140ms
  broker.addSlave(
    new PassiveModbusSlave({ topicDeviceId: 'GW_SCALE', slaveId: 2, offline: true }),
  );

  const d1 = makeDevice({
    id: 's1',
    topicDeviceId: 'GW_SCALE',
    slaveAddress: '1',
    pollResponseTimeoutMs: 80,
    lateResponseGraceMs: 120,
  });
  const d2 = makeDevice({
    id: 's2',
    topicDeviceId: 'GW_SCALE',
    slaveAddress: '2',
    pollResponseTimeoutMs: 80,
    lateResponseGraceMs: 60,
    offlineFailureThreshold: 1,
  });

  const { brokerRepo, deviceRepo } = createInMemoryRepos([d1, d2]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.isGatewaySubscriptionReady('GW_SCALE'), 1500);

    const regs = await comm.readRegisters(d1, 150, 10);
    assert.equal(regs[5], 42);
    const snap1 = comm.getAuthoritativeSnapshot(d1);
    assert.equal(snap1.registers[155], 42);
    assert.ok(comm.getStatusSummary().metrics.softTimeouts >= 1);
    assert.ok(comm.getStatusSummary().metrics.acceptedLateResponses >= 1);

    await assert.rejects(() => comm.readRegisters(d2, 150, 10), /timed out/);
    assert.equal(comm.getAuthoritativeSnapshot(d2).availability, 'offline');
  } finally {
    comm.disconnect();
  }
});

test('10 Slaves per Master + 2 independent Masters concurrent polling with 1 active tx per bus', async () => {
  const broker = new MockMqttBroker();
  const devices = [];
  for (const gw of ['GW_A', 'GW_B']) {
    for (let s = 1; s <= 10; s++) {
      const slave = broker.addSlave(
        new PassiveModbusSlave({
          topicDeviceId: gw,
          slaveId: s,
          delayMs: s === 3 && gw === 'GW_A' ? 0 : 12,
          offline: s === 3 && gw === 'GW_A',
        }),
      );
      slave.registers[155] = s * 7;
      devices.push(
        makeDevice({
          id: `${gw}-s${s}`,
          topicDeviceId: gw,
          macAddress: gw,
          slaveAddress: String(s),
          autoPolling: true,
          fetchingInterval: 60,
          pollResponseTimeoutMs: 70,
          lateResponseGraceMs: 20,
          offlineFailureThreshold: 2,
        }),
      );
    }
  }

  const { brokerRepo, deviceRepo } = createInMemoryRepos(devices);
  const comm = new CommunicationService(brokerRepo, deviceRepo);

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(
      () =>
        comm.isGatewaySubscriptionReady('GW_A') &&
        comm.isGatewaySubscriptionReady('GW_B'),
      2000,
    );

    // Wait for all 10 GW_B slaves and 9 healthy GW_A slaves to report online
    await waitFor(() => {
      const bOk = devices
        .filter((d) => d.topicDeviceId === 'GW_B')
        .every((d) => comm.getAuthoritativeSnapshot(d)?.registers?.[155] > 0);
      const aOk = devices
        .filter((d) => d.topicDeviceId === 'GW_A' && d.slaveAddress !== '3')
        .every((d) => comm.getAuthoritativeSnapshot(d)?.registers?.[155] > 0);
      return bOk && aOk;
    }, 5000);

    const summary = comm.getStatusSummary();
    assert.equal(summary.masterStates.length, 2);
    assert.ok(summary.metrics.maxObservedGlobalInFlight >= 2);
    assert.equal(
      comm.getAuthoritativeSnapshot(devices.find((d) => d.id === 'GW_B-s10')).registers[155],
      70,
    );
  } finally {
    comm.disconnect();
  }
});

test('Sensor fault mapping (liveBase+1 vs liveBase+2) and independent write verification timeout', async () => {
  const broker = new MockMqttBroker();
  const s1 = broker.addSlave(
    new PassiveModbusSlave({ topicDeviceId: 'GW_FAULT', slaveId: 5, delayMs: 20 }),
  );
  // Reg 152 (liveBase+1) = 0 (NO_FAULT), Reg 153 (liveBase+2) = 1 (SENSOR CONNECTED)
  s1.registers[152] = 0;
  s1.registers[153] = 1;
  s1.registers[154] = 0;
  s1.registers[155] = 228;
  s1.registers[156] = 26;
  s1.registers[251] = 250;

  const dev = makeDevice({
    id: 'dev-fault',
    topicDeviceId: 'GW_FAULT',
    macAddress: 'GW_FAULT',
    slaveAddress: '5',
    writeAckTimeoutMs: 500,
    writeVerificationTimeoutMs: 500,
    lateResponseGraceMs: 0,
  });

  const { brokerRepo, deviceRepo } = createInMemoryRepos([dev]);
  const comm = new CommunicationService(brokerRepo, deviceRepo);
  const towerRepo = {
    findOne: async () => ({ id: 'tower-1', societyId: 'soc-1' }),
    find: async () => [{ id: 'tower-1', societyId: 'soc-1' }],
  };
  const socRepo = {
    findOne: async () => ({ id: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1' }),
    find: async () => [{ id: 'soc-1', organisationId: 'org-1', distributorId: 'dist-1' }],
  };
  const noopRepo = {
    findOne: async () => null,
    find: async () => [],
  };
  const { User } = require('../dist/users/entities/user.entity');
  const { Device } = require('../dist/devices/entities/device.entity');
  const { Tower } = require('../dist/towers/entities/tower.entity');
  const { Society } = require('../dist/societies/entities/society.entity');
  const mockDataSource = {
    getRepository: (ent) => {
      if (ent === User) {
        return {
          findOne: async () => ({
            id: 'u1',
            username: 'sa',
            isEnabled: true,
            assignments: [{ id: 'a1', role: RoleName.SUPER_ADMIN, isEnabled: true, deletedAt: null }],
          }),
        };
      }
      if (ent === Device) return deviceRepo;
      if (ent === Tower) return towerRepo;
      if (ent === Society) return socRepo;
      return noopRepo;
    },
  };
  const devicesService = new DevicesService(
    deviceRepo,
    towerRepo,
    socRepo,
    noopRepo,
    noopRepo,
    mockDataSource,
    { log: async () => {} },
    comm,
  );

  try {
    await comm.connect(() => broker.createClient());
    await waitFor(() => comm.isGatewaySubscriptionReady('GW_FAULT'), 1500);

    await comm.readRegisters(dev, 150, 10);
    const superAdmin = {
      userId: 'u1',
      username: 'sa',
      role: RoleName.SUPER_ADMIN,
      activeAssignment: { id: 'a1', role: RoleName.SUPER_ADMIN },
      workspace: { portal: 'platform_admin', assignmentId: 'a1', role: RoleName.SUPER_ADMIN },
    };
    const dash = await devicesService.getTanksDashboard(superAdmin, dev.id);
    assert.equal(dash.tanks[0].faultState, 'NO_FAULT');
    assert.equal(dash.tanks[0].sensorConnectState, 'CONNECTED');
    assert.equal(dash.tanks[0].levelPercent, 26);

    // Update tankHeightCm via updateSlotSettings -> writes Reg 251 over FC06 + FC03
    const updated = await devicesService.updateSlotSettings(
      superAdmin,
      dev.id,
      1,
      { tankHeightCm: 300 },
    );
    assert.equal(updated.batchStatus, 'VERIFIED_SUCCESS');
    assert.equal(s1.registers[251], 300);
  } finally {
    comm.disconnect();
  }
});
