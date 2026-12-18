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

export type ModbusFrameClassification =
  | 'VALID_SINGLE_FRAME'
  | 'VALID_MULTI_FRAME_PAYLOAD'
  | 'VALID_EXTRACTED_FRAME'
  | 'INVALID_CRC'
  | 'TRUNCATED_FRAME'
  | 'INVALID_LENGTH'
  | 'INVALID_BYTE_COUNT'
  | 'UNSUPPORTED_FUNCTION';

export interface ExtractedModbusFrame {
  offset: number;
  length: number;
  rawHex: string;
  decoded: DecodedModbusResponse;
}

export interface ModbusFrameExtractionResult {
  classification: ModbusFrameClassification;
  frames: ExtractedModbusFrame[];
  rejectedOffset?: number;
  rejectedLength?: number;
  rejectedReason?: string;
}

/**
 * Bounded, deterministic RTU frame extractor for MQTT MODBUS/RES payloads.
 * Extracts sequential length-validated, CRC-verified frames without scanning
 * arbitrary byte offsets or fabricating missing bytes.
 */
export function extractModbusRtuFrames(
  bytes: Uint8Array,
  opts?: { maxPayloadBytes?: number; maxFrames?: number },
): ModbusFrameExtractionResult {
  const maxPayloadBytes = opts?.maxPayloadBytes ?? 4096;
  const maxFrames = opts?.maxFrames ?? 16;

  if (!bytes || bytes.length === 0 || bytes.length > maxPayloadBytes) {
    return {
      classification: 'INVALID_LENGTH',
      frames: [],
      rejectedOffset: 0,
      rejectedLength: bytes ? bytes.length : 0,
      rejectedReason: bytes && bytes.length > maxPayloadBytes ? 'Payload exceeds maxPayloadBytes' : 'Empty payload',
    };
  }

  const frames: ExtractedModbusFrame[] = [];
  let offset = 0;
  let rejectedOffset: number | undefined;
  let rejectedLength: number | undefined;
  let rejectedReason: string | undefined;
  let errorClass: ModbusFrameClassification = 'INVALID_LENGTH';

  while (offset < bytes.length && frames.length < maxFrames) {
    const remaining = bytes.length - offset;
    if (remaining < 5) {
      rejectedOffset = offset;
      rejectedLength = remaining;
      rejectedReason = 'Truncated trailing RTU segment (< 5 bytes)';
      errorClass = 'TRUNCATED_FRAME';
      break;
    }

    const fc = bytes[offset + 1];
    let expectedLen = 0;
    if ((fc & 0x80) !== 0) {
      expectedLen = 5;
    } else if (fc === 0x03 || fc === 0x04) {
      const byteCount = bytes[offset + 2];
      if (byteCount === 0 || byteCount % 2 !== 0 || byteCount > 250) {
        rejectedOffset = offset;
        rejectedLength = remaining;
        rejectedReason = `Invalid FC0${fc} byte count (${byteCount})`;
        errorClass = 'INVALID_BYTE_COUNT';
        break;
      }
      expectedLen = 3 + byteCount + 2;
    } else if (fc === 0x06) {
      expectedLen = 8;
    } else {
      rejectedOffset = offset;
      rejectedLength = remaining;
      rejectedReason = `Unsupported Modbus function code 0x${fc.toString(16)}`;
      errorClass = 'UNSUPPORTED_FUNCTION';
      break;
    }

    if (offset + expectedLen > bytes.length) {
      rejectedOffset = offset;
      rejectedLength = remaining;
      rejectedReason = `Truncated RTU frame (expected ${expectedLen} bytes, got ${remaining})`;
      errorClass = 'TRUNCATED_FRAME';
      break;
    }

    const slice = bytes.subarray(offset, offset + expectedLen);
    const decoded = decodeModbusRtuResponse(slice);
    if (!decoded.valid) {
      rejectedOffset = offset;
      rejectedLength = remaining;
      rejectedReason = decoded.error || 'CRC mismatch';
      errorClass = decoded.error === 'CRC mismatch' ? 'INVALID_CRC' : 'INVALID_LENGTH';
      break;
    }

    frames.push({
      offset,
      length: expectedLen,
      rawHex: Buffer.from(slice).toString('hex'),
      decoded,
    });
    offset += expectedLen;
  }

  if (frames.length === 0) {
    return {
      classification: errorClass,
      frames: [],
      rejectedOffset: rejectedOffset ?? 0,
      rejectedLength: rejectedLength ?? bytes.length,
      rejectedReason: rejectedReason ?? 'No valid RTU frames extracted',
    };
  }

  if (rejectedOffset !== undefined || offset < bytes.length) {
    return {
      classification: 'VALID_EXTRACTED_FRAME',
      frames,
      rejectedOffset: rejectedOffset ?? offset,
      rejectedLength: rejectedLength ?? bytes.length - offset,
      rejectedReason: rejectedReason ?? 'Max extracted frames reached',
    };
  }

  return {
    classification: frames.length === 1 ? 'VALID_SINGLE_FRAME' : 'VALID_MULTI_FRAME_PAYLOAD',
    frames,
  };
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
