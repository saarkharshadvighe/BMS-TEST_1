const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { DevicesService } = require(path.join(__dirname, '..', 'dist', 'devices', 'devices.service.js'));

const service = Object.create(DevicesService.prototype);

test('accepts hardware controller IDs used as MQTT topic roots', () => {
  assert.equal(service.normalizeMacAddress('SE-2026120105'), 'SE-2026120105');
  assert.equal(service.normalizeMacAddress('  WM_AABBCCDDEEFF '), 'WM_AABBCCDDEEFF');
});

test('still normalises MAC addresses', () => {
  assert.equal(service.normalizeMacAddress('aa-bb-cc-dd-ee-ff'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(service.normalizeMacAddress('AA:BB:CC:DD:EE:FF'), 'AA:BB:CC:DD:EE:FF');
});

test('rejects IDs that would break MQTT topics', () => {
  for (const bad of ['SE/2026', 'SE+1', 'SE#1', 'a b c', 'ab']) {
    assert.throws(() => service.normalizeMacAddress(bad), /Controller ID/, bad);
    assert.throws(() => service.normalizeTopicDeviceId(bad), /Topic Device ID/, bad);
  }
});
