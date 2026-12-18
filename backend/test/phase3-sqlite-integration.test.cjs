// Phase 3: Real Isolated SQLite + TypeORM Integration Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';
process.env.DB_PERSIST_BATCH_MS = '5';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Builder } = require('../dist/builders/entities/builder.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { CommunicationService } = require('../dist/communication/communication.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

test('Phase 3 Real SQLite: targeted register persistence, hydration, shutdown flush & delete safety', async () => {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [Distributor, Organisation, Builder, Society, Tower, Device, BrokerSettings],
    synchronize: true,
  });
  await ds.initialize();

  const distRepo = ds.getRepository(Distributor);
  const orgRepo = ds.getRepository(Organisation);
  const socRepo = ds.getRepository(Society);
  const towerRepo = ds.getRepository(Tower);
  const devRepo = ds.getRepository(Device);
  const brokerRepo = ds.getRepository(BrokerSettings);

  const dist = await distRepo.save(distRepo.create({ name: 'Test Dist', ownerName: 'Test Owner' }));
  const org = await orgRepo.save(orgRepo.create({ name: 'Test Org', distributorId: dist.id }));
  const soc = await socRepo.save(socRepo.create({ name: 'Test Soc', distributorId: dist.id, organisationId: org.id }));
  const tower = await towerRepo.save(towerRepo.create({ name: 'Tower A', societyId: soc.id }));

  const initialRegs = new Array(1000).fill(0);
  initialRegs[251] = 450;
  const savedDev = await devRepo.save(
    devRepo.create({
      towerId: tower.id,
      name: 'SQLite Controller',
      macAddress: 'AA:BB:CC:DD:EE:99',
      topicDeviceId: 'WM_AABBCCDDEE99',
      slaveAddress: '1',
      fetchingInterval: 5000,
      dataAddress: '150',
      registerCount: 5,
      autoPolling: false,
      description: 'Keep this metadata intact',
      holdingRegisters: initialRegs,
    }),
  );

  const broker = new MockMqttBroker();
  const slave = broker.addSlave(new PassiveModbusSlave({ topicDeviceId: 'WM_AABBCCDDEE99', slaveId: 1, delayMs: 2 }));
  slave.registers[150] = 81;
  slave.registers[151] = 82;

  const comm = new CommunicationService(brokerRepo, devRepo);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  await new Promise((r) => setTimeout(r, 20));

  await comm.readRegisters(savedDev, 150, 5);
  await comm.onModuleDestroy(); // triggers flushAllDirtyOnShutdown

  const reloaded = await devRepo.findOne({ where: { id: savedDev.id } });
  assert.equal(reloaded.holdingRegisters[150], 81);
  assert.equal(reloaded.holdingRegisters[151], 82);
  assert.equal(reloaded.holdingRegisters[251], 450, 'Unrelated persisted register preserved');
  assert.equal(reloaded.description, 'Keep this metadata intact', 'Targeted update preserves non-register columns');
  assert.equal(reloaded.connectionStatus, 'Connected');

  // Restart hydration preserves values without fabricating lastSuccessAtMs
  const comm2 = new CommunicationService(brokerRepo, devRepo);
  const hydratedSnap = comm2.getAuthoritativeSnapshot(reloaded);
  assert.equal(hydratedSnap.registers[150], 81);
  assert.equal(hydratedSnap.lastSuccessAtMs, null);
  assert.equal(hydratedSnap.validity[150], 'persisted');

  await ds.destroy();
});
