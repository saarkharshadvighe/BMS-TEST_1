export type WireAddressingMode = 'zero-based' | 'one-based';

export function validateModbusSlaveId(slaveId: number): { valid: boolean; error?: string } {
  if (!Number.isInteger(slaveId) || slaveId < 1 || slaveId > 247) {
    return { valid: false, error: `Invalid Modbus slave address ${slaveId} (must be integer 1..247)` };
  }
  return { valid: true };
}

export function validateModbusReadBounds(
  startAddr: number,
  qty: number,
  bankSize = 1000,
): { valid: boolean; error?: string } {
  if (!Number.isInteger(startAddr) || startAddr < 0 || startAddr >= bankSize) {
    return { valid: false, error: `Invalid start register ${startAddr} (must be integer 0..${bankSize - 1})` };
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > 125) {
    return { valid: false, error: `Invalid FC03 register quantity ${qty} (must be integer 1..125)` };
  }
  if (startAddr + qty > bankSize) {
    return { valid: false, error: `Register range [${startAddr}..${startAddr + qty - 1}] exceeds ${bankSize}-register bounds` };
  }
  return { valid: true };
}

export function validateModbusWriteBounds(
  address: number,
  value: number,
  bankSize = 1000,
): { valid: boolean; error?: string } {
  if (!Number.isInteger(address) || address < 0 || address >= bankSize) {
    return { valid: false, error: `Invalid write register ${address} (must be integer 0..${bankSize - 1})` };
  }
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    return { valid: false, error: `Invalid FC06 register value ${value} (must be integer 0..65535)` };
  }
  return { valid: true };
}

export function toModbusWireAddress(
  holdingRegIndex: number,
  mode: WireAddressingMode = 'zero-based',
): number {
  if (mode === 'one-based') {
    return Math.max(0, holdingRegIndex - 1);
  }
  return holdingRegIndex;
}

export function fromModbusWireAddress(
  wireAddress: number,
  mode: WireAddressingMode = 'zero-based',
): number {
  if (mode === 'one-based') {
    return wireAddress + 1;
  }
  return wireAddress;
}

export interface DecodedModbusRequest {
  valid: boolean;
  slaveId: number;
  functionCode: number;
  wireAddress: number;
  qtyOrValue: number;
  error?: string;
}

export function decodeModbusRtuRequest(bytes: Uint8Array): DecodedModbusRequest {
  if (bytes.length !== 8) {
    return { valid: false, slaveId: 0, functionCode: 0, wireAddress: 0, qtyOrValue: 0, error: `Unsupported request frame length ${bytes.length} (expected 8)` };
  }
  const expectedCrc = computeModbusCrc16(bytes.subarray(0, 6));
  const actualCrc = bytes[6] | (bytes[7] << 8);
  if (expectedCrc !== actualCrc) {
    return { valid: false, slaveId: bytes[0], functionCode: bytes[1], wireAddress: 0, qtyOrValue: 0, error: 'CRC-16 mismatch' };
  }
  const slaveId = bytes[0];
  const functionCode = bytes[1];
  if (functionCode !== 3 && functionCode !== 6) {
    return { valid: false, slaveId, functionCode, wireAddress: 0, qtyOrValue: 0, error: `Unsupported Modbus FC0${functionCode} (only FC03/FC06 permitted)` };
  }
  const wireAddress = (bytes[2] << 8) | bytes[3];
  const qtyOrValue = (bytes[4] << 8) | bytes[5];
  if (functionCode === 3 && (qtyOrValue < 1 || qtyOrValue > 125)) {
    return { valid: false, slaveId, functionCode, wireAddress, qtyOrValue, error: `Invalid FC03 quantity ${qtyOrValue}` };
  }
  return { valid: true, slaveId, functionCode, wireAddress, qtyOrValue };
}

export function computeModbusCrc16(bytes: Uint8Array | number[]): number {
  let crc = 0xffff;
  for (let idx = 0; idx < bytes.length; idx++) {
    crc ^= bytes[idx] & 0xff;
    for (let i = 0; i < 8; i++) {
      if ((crc & 0x0001) !== 0) {
        crc = (crc >> 1) ^ 0xa001;
      } else {
        crc = crc >> 1;
      }
    }
  }
  return crc & 0xffff;
}

export function buildModbusRtuReadBytes(
  slaveId: number,
  functionCode: 3 | 4,
  startAddress: number,
  quantity: number,
): Buffer {
  const frame = [
    slaveId & 0xff,
    functionCode & 0xff,
    (startAddress >> 8) & 0xff,
    startAddress & 0xff,
    (quantity >> 8) & 0xff,
    quantity & 0xff,
  ];
  const crc = computeModbusCrc16(frame);
  frame.push(crc & 0xff, (crc >> 8) & 0xff);
  return Buffer.from(frame);
}

export function buildModbusRtuWriteSingleBytes(
  slaveId: number,
  registerAddress: number,
  value: number,
): Buffer {
  const frame = [
    slaveId & 0xff,
    0x06,
    (registerAddress >> 8) & 0xff,
    registerAddress & 0xff,
    (value >> 8) & 0xff,
    value & 0xff,
  ];
  const crc = computeModbusCrc16(frame);
  frame.push(crc & 0xff, (crc >> 8) & 0xff);
  return Buffer.from(frame);
}

export function computeRs485WireTimeMs(
  reqBytes: number,
  resBytes: number,
  baudrate: number,
  dataBits = 8,
  parity = 0,
  stopBits = 1,
): number {
  const parityBits = parity === 0 ? 0 : 1;
  const bitsPerByte = 1 + dataBits + parityBits + stopBits;
  return ((reqBytes + resBytes) * bitsPerByte * 1000) / Math.max(300, baudrate);
}

export interface DecodedModbusResponse {
  valid: boolean;
  slaveId: number;
  functionCode: number;
  isException?: boolean;
  exceptionCode?: number;
  registers?: number[];
  writeAddress?: number;
  writeValue?: number;
  error?: string;
}

export function decodeModbusRtuResponse(bytes: Uint8Array): DecodedModbusResponse {
  if (bytes.length < 5) {
    return { valid: false, slaveId: 0, functionCode: 0, error: 'Frame too short' };
  }
  const expectedCrc = computeModbusCrc16(bytes.subarray(0, bytes.length - 2));
  const actualCrc = bytes[bytes.length - 2] | (bytes[bytes.length - 1] << 8);
  if (expectedCrc !== actualCrc) {
    return { valid: false, slaveId: bytes[0], functionCode: bytes[1], error: 'CRC mismatch' };
  }

  const slaveId = bytes[0];
  const fc = bytes[1];

  if ((fc & 0x80) !== 0) {
    return {
      valid: true,
      slaveId,
      functionCode: fc & 0x7f,
      isException: true,
      exceptionCode: bytes[2],
    };
  }

  if (fc === 0x03 || fc === 0x04) {
    const byteCount = bytes[2];
    if (bytes.length < 3 + byteCount + 2 || byteCount % 2 !== 0) {
      return { valid: false, slaveId, functionCode: fc, error: 'Invalid FC03 byte count' };
    }
    const registers: number[] = [];
    for (let i = 0; i < byteCount; i += 2) {
      registers.push((bytes[3 + i] << 8) | bytes[3 + i + 1]);
    }
    return { valid: true, slaveId, functionCode: fc, registers };
  }

  if (fc === 0x06 && bytes.length >= 8) {
    const writeAddress = (bytes[2] << 8) | bytes[3];
    const writeValue = (bytes[4] << 8) | bytes[5];
    return { valid: true, slaveId, functionCode: fc, writeAddress, writeValue };
  }

  return { valid: true, slaveId, functionCode: fc };
}

export interface ExpectedModbusTransaction {
  slaveId: number;
  functionCode: 3 | 4 | 6;
  quantityOrValue: number;
  expectedWriteAddress?: number;
  expectedWriteValue?: number;
}

export function matchModbusResponse(
  topicSlaveId: number,
  decoded: DecodedModbusResponse,
  tx: ExpectedModbusTransaction,
): boolean {
  if (!decoded.valid) return false;
  if (topicSlaveId > 0 && topicSlaveId !== tx.slaveId) return false;
  if (decoded.slaveId !== tx.slaveId) return false;
  if (decoded.functionCode !== tx.functionCode) return false;
  if (decoded.isException) return true;
  if (tx.functionCode === 3 || tx.functionCode === 4) {
    return Boolean(decoded.registers && decoded.registers.length === tx.quantityOrValue);
  }
  if (tx.functionCode === 6) {
    if (
      decoded.writeAddress === undefined ||
      decoded.writeAddress !== tx.expectedWriteAddress
    ) {
      return false;
    }
    if (
      tx.expectedWriteValue !== undefined &&
      decoded.writeValue !== tx.expectedWriteValue
    ) {
      return false;
    }
    return true;
  }
  return false;
}
