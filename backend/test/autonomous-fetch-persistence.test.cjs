'use strict';

const assert = require('node:assert/strict');
const { DataSource } = require('typeorm');
const {
  AddBrokerAutoConnectEnabled1700000000009,
} = require('../dist/database/migrations/1700000000009-AddBrokerAutoConnectEnabled');
const { BrokerSettings } = require('../dist/communication/entities/broker-settings.entity');

(async () => {
  const ds = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [BrokerSettings],
    synchronize: false,
  });
  await ds.initialize();
  try {
    // Create legacy broker_settings table without auto_connect_enabled
    await ds.query(`
      CREATE TABLE "broker_settings" (
        "id" varchar PRIMARY KEY NOT NULL,
        "mqtt_host" varchar NOT NULL DEFAULT ('network.saark.in'),
        "mqtt_port" integer NOT NULL DEFAULT (1884),
        "keep_alive_seconds" integer NOT NULL DEFAULT (60),
        "root_topic" varchar NOT NULL DEFAULT (''),
        "wire_addressing_mode" varchar NOT NULL DEFAULT ('zero-based'),
        "raw_modbus_diag_enabled" boolean NOT NULL DEFAULT (0),
        "raw_modbus_topic_filter" varchar NOT NULL DEFAULT ('+/MODBUS/#'),
        "client_id" varchar NOT NULL DEFAULT ('SAARK_PLATFORM_21D3599C'),
        "updated_at" datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);

    const mig = new AddBrokerAutoConnectEnabled1700000000009();
    await mig.up(ds.createQueryRunner());
    // Idempotent second run
    await mig.up(ds.createQueryRunner());

    const repo = ds.getRepository(BrokerSettings);
    const saved = await repo.save(
      repo.create({
        mqttHost: 'network.saark.in',
        mqttPort: 1884,
        autoConnectEnabled: true,
      }),
    );
    const loaded1 = await repo.findOneByOrFail({ id: saved.id });
    assert.equal(Boolean(loaded1.autoConnectEnabled), true, 'autoConnectEnabled=true must persist');

    loaded1.autoConnectEnabled = false;
    await repo.save(loaded1);
    const loaded2 = await repo.findOneByOrFail({ id: saved.id });
    assert.equal(Boolean(loaded2.autoConnectEnabled), false, 'autoConnectEnabled=false must persist');

    console.log('autonomous-fetch-persistence.test.cjs: ALL ASSERTIONS PASSED');
  } finally {
    await ds.destroy();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
