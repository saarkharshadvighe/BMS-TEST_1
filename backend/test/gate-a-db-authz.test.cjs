// GATE A Final: Real SQLite TypeORM Service-Level Pre-Dispatch Authorization Integration Tests
process.env.NODE_ENV = 'test';
process.env.MQTT_TEST_ISOLATED = 'true';
process.env.SQLITE_DB_PATH = ':memory:';

require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const { User } = require('../dist/users/entities/user.entity');
const { Role } = require('../dist/users/entities/role.entity');
const { Permission } = require('../dist/users/entities/permission.entity');
const { UserRoleAssignment } = require('../dist/users/entities/user-role-assignment.entity');
const { ResidentMembership } = require('../dist/residential/entities/resident-membership.entity');
const { Distributor } = require('../dist/distributors/entities/distributor.entity');
const { Organisation } = require('../dist/organisations/entities/organisation.entity');
const { Society } = require('../dist/societies/entities/society.entity');
const { Tower } = require('../dist/towers/entities/tower.entity');
const { Flat } = require('../dist/flats/entities/flat.entity');
const { Device } = require('../dist/devices/entities/device.entity');
const { MasterController } = require('../dist/devices/entities/master-controller.entity');
const { SlaveController } = require('../dist/devices/entities/slave-controller.entity');
const { DeviceReading } = require('../dist/devices/entities/device-reading.entity');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');
const { Builder } = require('../dist/builders/entities/builder.entity');
const { CommunicationService } = require('../dist/communication/communication.service');
const { DevicesService } = require('../dist/devices/devices.service');
const { MockMqttBroker, PassiveModbusSlave } = require('./fixtures/passive-modbus-broker.cjs');

async function setupDbAndServices() {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [
      User, Role, Permission, UserRoleAssignment, ResidentMembership,
      Distributor, Organisation, Builder, Society, Tower, Flat,
      Device, MasterController, SlaveController, DeviceReading, BrokerSettings,
    ],
    synchronize: true,
  });
  await ds.initialize();

  const dist = await ds.getRepository(Distributor).save({ name: 'Dist A', ownerName: 'Owner A' });
  const org = await ds.getRepository(Organisation).save({ name: 'Org A', distributorId: dist.id });
  const soc1 = await ds.getRepository(Society).save({ name: 'Soc 1', distributorId: dist.id, organisationId: org.id });
  const soc2 = await ds.getRepository(Society).save({ name: 'Soc 2', distributorId: dist.id, organisationId: org.id });
  const tower1 = await ds.getRepository(Tower).save({ name: 'Tower 1', societyId: soc1.id });
  const tower2 = await ds.getRepository(Tower).save({ name: 'Tower 2', societyId: soc2.id });

  const brokerRepo = ds.getRepository(BrokerSettings);
  await brokerRepo.save({
    mqttHost: '127.0.0.1', mqttPort: 1884, keepAliveSeconds: 60, rootTopic: '',
    wireAddressingMode: 'zero-based', rawModbusDiagEnabled: false, rawModbusTopicFilter: '', clientId: 'SAARK_DB_AUTHZ',
  });

  const devRepo = ds.getRepository(Device);
  const dev = await devRepo.save({
    towerId: tower1.id, name: 'Tank Controller', topicDeviceId: 'WM_DBAUTH', slaveAddress: '1',
    fetchingInterval: 15000, dataAddress: '150', registerCount: 10, baudrate: 9600,
    dataBits: 8, parity: 0, stopBits: 1, autoPolling: false, isEnabled: true,
    connectionStatus: 'Connected', holdingRegisters: new Array(1000).fill(0),
  });

  const userRepo = ds.getRepository(User);
  const assignRepo = ds.getRepository(UserRoleAssignment);
  const userEntity = await userRepo.save({
    username: 'sochead1', email: 'sh@saark.test', passwordHash: 'x', fullName: 'Society Head', isEnabled: true,
  });
  const assignEntity = await assignRepo.save({
    userId: userEntity.id, role: 'society_admin', distributorId: dist.id, organisationId: org.id, societyId: soc1.id, isEnabled: true,
  });
  const superEntity = await userRepo.save({
    username: 'sa1', email: 'sa@saark.test', passwordHash: 'x', fullName: 'Super Admin', isEnabled: true,
  });
  const superAssign = await assignRepo.save({
    userId: superEntity.id, role: 'super_admin', isEnabled: true,
  });

  const authUser = {
    userId: userEntity.id,
    username: userEntity.username,
    email: userEntity.email,
    fullName: userEntity.fullName,
    workspace: { portal: 'society_head', assignmentId: assignEntity.id, role: 'society_admin' },
    activeAssignment: {
      id: assignEntity.id, role: 'society_admin',
      distributorId: dist.id, organisationId: org.id, societyId: soc1.id,
    },
    assignments: [],
  };

  const superAuthUser = {
    userId: superEntity.id,
    username: superEntity.username,
    email: superEntity.email,
    fullName: superEntity.fullName,
    workspace: { portal: 'platform_admin', assignmentId: superAssign.id, role: 'super_admin' },
    activeAssignment: { id: superAssign.id, role: 'super_admin' },
    assignments: [],
  };

  const broker = new MockMqttBroker();
  const slave = new PassiveModbusSlave({ topicDeviceId: 'WM_DBAUTH', slaveId: 1, delayMs: 40 });
  broker.addSlave(slave);

  const comm = new CommunicationService(brokerRepo, devRepo, ds);
  process.env.MQTT_HOST = '127.0.0.1';
  await comm.connect(() => broker.createClient());
  while (!comm.isHardwareConnected()) await new Promise((r) => setTimeout(r, 5));

  const devicesService = new DevicesService(
    devRepo,
    ds.getRepository(Tower),
    ds.getRepository(Society),
    ds.getRepository(Organisation),
    ds.getRepository(Distributor),
    ds,
    { log: async () => {} },
    comm,
  );

  return { ds, broker, comm, devicesService, dev, userRepo, assignRepo, userEntity, assignEntity, superEntity, authUser, superAuthUser, soc2, tower2 };
}

test('Gate A DB AuthZ: authorized queued write succeeds, while DB user disable/role revoke/scope change/device reassign/DB error cancel with 0 FC06', async () => {
  const ctx = await setupDbAndServices();
  const { ds, broker, comm, devicesService, dev, userRepo, assignRepo, userEntity, assignEntity, superEntity, authUser, superAuthUser, soc2, tower2 } = ctx;

  try {
    // 1. Authorized queued write succeeds
    const pRead1 = comm.readRegisters(dev, 150, 5);
    const pOk = devicesService.updateRegisterValue(authUser, dev.id, 251, 211);
    await pRead1;
    const resOk = await pOk;
    assert.equal(resOk.hwWriteStatus, 'verified');
    assert.equal(resOk.writeResult.verified, true);

    const countFc06 = () => broker.publishedMessages.filter((m) => m.topic.includes('/REQ/') && m.buf[1] === 6).length;
    let baselineFc06 = countFc06();

    // 2. User disabled in DB after queueing
    const pRead2 = comm.readRegisters(dev, 150, 5);
    const pDisabled = devicesService.updateRegisterValue(authUser, dev.id, 251, 222);
    await userRepo.update(userEntity.id, { isEnabled: false });
    await pRead2;
    await assert.rejects(() => pDisabled, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'Disabled user must publish 0 FC06');
    await userRepo.update(userEntity.id, { isEnabled: true });

    // 3. Role assignment revoked in DB after queueing
    const pRead3 = comm.readRegisters(dev, 150, 5);
    const pRole = devicesService.updateRegisterValue(authUser, dev.id, 251, 223);
    await assignRepo.update(assignEntity.id, { isEnabled: false });
    await pRead3;
    await assert.rejects(() => pRole, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'Revoked role must publish 0 FC06');
    await assignRepo.update(assignEntity.id, { isEnabled: true });

    // 4. Society access changed in DB after queueing
    const pRead4 = comm.readRegisters(dev, 150, 5);
    const pSoc = devicesService.updateRegisterValue(authUser, dev.id, 251, 224);
    await assignRepo.update(assignEntity.id, { societyId: soc2.id });
    await pRead4;
    await assert.rejects(() => pSoc, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'Removed society scope must publish 0 FC06');
    await assignRepo.update(assignEntity.id, { societyId: dev.towerId ? assignEntity.societyId : assignEntity.societyId });

    // 5. Device reassigned to another tower in DB before dispatch
    const origTowerId = dev.towerId;
    const pRead5 = comm.readRegisters(dev, 150, 5);
    const pReassign = devicesService.updateRegisterValue(authUser, dev.id, 251, 225);
    await ds.getRepository(Device).update(dev.id, { towerId: tower2.id });
    await pRead5;
    await assert.rejects(() => pReassign, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'Reassigned device must publish 0 FC06');
    await ds.getRepository(Device).update(dev.id, { towerId: origTowerId });

    // 6. Managed diagnostic quick command cancelled when SUPER_ADMIN disabled in DB before dispatch
    const pRead6 = comm.readRegisters(dev, 150, 5);
    const pDiag = comm.sendModbusQuickCommand({ deviceId: dev.id, fc: 6, address: 251, qtyOrValue: 300 }, superAuthUser);
    await userRepo.update(superEntity.id, { isEnabled: false });
    await pRead6;
    await assert.rejects(() => pDiag, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'Disabled diagnostic admin must publish 0 FC06');

    // 7. Authorization DB lookup failure fails closed
    const origGetRepo = ds.getRepository.bind(ds);
    ds.getRepository = () => { throw new Error('DB unavailable'); };
    const pRead7 = comm.readRegisters(dev, 150, 5);
    const pDbErr = devicesService.updateRegisterValue(authUser, dev.id, 251, 226);
    await pRead7;
    await assert.rejects(() => pDbErr, /authorization revoked/i);
    assert.equal(countFc06(), baselineFc06, 'DB auth failure must fail closed with 0 FC06');
    ds.getRepository = origGetRepo;
  } finally {
    await comm.disconnect();
    await ds.destroy();
  }
});
