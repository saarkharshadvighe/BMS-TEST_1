import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
  computeModbusCrc16,
  computeRs485WireTimeMs,
  decodeModbusRtuResponse,
  matchModbusResponse,
  toModbusWireAddress,
} from './modbus-raw';

test('CRC-16/MODBUS matches known standard vector', () => {
  // Standard Modbus RTU: slave 1, FC03, addr 0x0000, qty 0x0001 -> CRC 0x0A84 -> [0x84, 0x0A]
  const frame = buildModbusRtuReadBytes(1, 3, 0, 1);
  assert.equal(frame.length, 8);
  assert.deepEqual([...frame], [0x01, 0x03, 0x00, 0x00, 0x00, 0x01, 0x84, 0x0a]);
});

test('FC03 build and decode registers round-trip', () => {
  const payload = [0x02, 0x03, 0x04, 0x01, 0x2c, 0x00, 0x32]; // 300, 50
  const crc = computeModbusCrc16(payload);
  const full = Buffer.from([...payload, crc & 0xff, (crc >> 8) & 0xff]);
  const decoded = decodeModbusRtuResponse(full);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.slaveId, 2);
  assert.equal(decoded.functionCode, 3);
  assert.deepEqual(decoded.registers, [300, 50]);
});

test('FC06 build and decode write single register', () => {
  const frame = buildModbusRtuWriteSingleBytes(1, 157, 1);
  assert.equal(frame.length, 8);
  const decoded = decodeModbusRtuResponse(frame);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.slaveId, 1);
  assert.equal(decoded.functionCode, 6);
  assert.equal(decoded.writeAddress, 157);
  assert.equal(decoded.writeValue, 1);
});

test('Modbus exception frame (0x83) decodes cleanly', () => {
  const exc = [0x01, 0x83, 0x02];
  const crc = computeModbusCrc16(exc);
  const full = Buffer.from([...exc, crc & 0xff, (crc >> 8) & 0xff]);
  const decoded = decodeModbusRtuResponse(full);
  assert.equal(decoded.valid, true);
  assert.equal(decoded.isException, true);
  assert.equal(decoded.functionCode, 3);
  assert.equal(decoded.exceptionCode, 2);
});

test('Bad CRC and short frames are rejected', () => {
  const short = decodeModbusRtuResponse(Buffer.from([0x01, 0x03, 0x00]));
  assert.equal(short.valid, false);
  assert.equal(short.error, 'Frame too short');

  const badCrc = decodeModbusRtuResponse(
    Buffer.from([0x01, 0x03, 0x02, 0x00, 0x01, 0x00, 0x00]),
  );
  assert.equal(badCrc.valid, false);
  assert.equal(badCrc.error, 'CRC mismatch');
});

test('RES matching verifies topic slave, payload slave, FC, and length/address', () => {
  const payload = [0x01, 0x03, 0x04, 0x00, 0x0a, 0x00, 0x14];
  const crc = computeModbusCrc16(payload);
  const decoded = decodeModbusRtuResponse(
    Buffer.from([...payload, crc & 0xff, (crc >> 8) & 0xff]),
  );
  assert.equal(
    matchModbusResponse(1, decoded, { slaveId: 1, functionCode: 3, quantityOrValue: 2 }),
    true,
  );
  // Wrong topic slave
  assert.equal(
    matchModbusResponse(2, decoded, { slaveId: 1, functionCode: 3, quantityOrValue: 2 }),
    false,
  );
  // Wrong payload slave
  assert.equal(
    matchModbusResponse(1, decoded, { slaveId: 2, functionCode: 3, quantityOrValue: 2 }),
    false,
  );
  // Wrong register count
  assert.equal(
    matchModbusResponse(1, decoded, { slaveId: 1, functionCode: 3, quantityOrValue: 79 }),
    false,
  );
});

test('Wire addressing mode and RS485 wire time helper', () => {
  assert.equal(toModbusWireAddress(150, 'zero-based'), 150);
  assert.equal(toModbusWireAddress(150, 'one-based'), 149);
  const ms = computeRs485WireTimeMs(8, 163, 9600, 8, 1, 1); // 11 bits/byte
  assert.ok(ms > 195 && ms < 197);
});
