export type RegisterClass =
  | 'fast_telemetry'
  | 'operational'
  | 'config'
  | 'system'
  | 'write_verification';

export interface ReadRequestSpec {
  deviceId: string;
  physicalBusKey: string;
  slaveAddress: number;
  startAddr: number;
  qty: number;
  configGeneration: number;
  connectionEpoch: number;
  createdAtMs: number;
  lastWriteAtMs: number;
  lastWriteSeq?: number;
}

/**
 * Classifies an existing SAARK BMS holding register address without altering
 * the register map or addressing conventions.
 */
export function classifyRegisterAddress(addr: number): RegisterClass {
  if (addr >= 150 && addr <= 228) return 'fast_telemetry';
  if ((addr >= 28 && addr <= 39) || (addr >= 101 && addr <= 104)) return 'operational';
  if (addr >= 251 && addr <= 327) return 'config';
  if (
    (addr >= 336 && addr <= 352) ||
    (addr >= 375 && addr <= 392) ||
    addr === 401 ||
    addr === 402
  ) {
    return 'system';
  }
  return 'config';
}

/**
 * Returns true if the register is a safety/actuator command where FC03 read-back
 * verification is mandatory even after a valid FC06 echo ACK.
 */
export function isActuatorOrModeRegister(addr: number): boolean {
  if (addr >= 151 && addr <= 228 && (addr - 151) % 10 === 6) return true; // RELAY_ON_OFF_CMD_*
  if (addr >= 251 && addr <= 327 && (addr - 251) % 10 === 4) return true; // SET_RELAY_CONTROL_MODE_*
  if (addr >= 375 && addr <= 377) return true; // DO_MOTOR_OFF / ON / DELAY
  if (addr >= 32 && addr <= 35) return true; // RL_1..4
  return false;
}

/**
 * Checks whether two contiguous/overlapping register ranges on the same device can be
 * safely combined into one FC03 request within the verified 100-register chunk limit.
 */
export function canGroupContiguousReads(
  a: Pick<ReadRequestSpec, 'deviceId' | 'configGeneration' | 'startAddr' | 'qty'>,
  b: Pick<ReadRequestSpec, 'deviceId' | 'configGeneration' | 'startAddr' | 'qty'>,
  maxChunkRegs = 100,
): { startAddr: number; qty: number } | null {
  if (a.deviceId !== b.deviceId || a.configGeneration !== b.configGeneration) {
    return null;
  }
  const aEnd = a.startAddr + a.qty;
  const bEnd = b.startAddr + b.qty;
  // Require contiguous or overlapping (no undocumented gaps bridged)
  if (aEnd < b.startAddr || bEnd < a.startAddr) {
    return null;
  }
  const mergedStart = Math.min(a.startAddr, b.startAddr);
  const mergedEnd = Math.max(aEnd, bEnd);
  const mergedQty = mergedEnd - mergedStart;
  if (mergedQty < 1 || mergedQty > maxChunkRegs) {
    return null;
  }
  return { startAddr: mergedStart, qty: mergedQty };
}

/**
 * Checks whether an incoming read request can safely coalesce onto an active
 * in-flight FC03 transaction without violating post-write ordering or bounds.
 */
export function canCoalescePendingRead(
  active: {
    fc: 3 | 6;
    deviceId: string;
    physicalBusKey: string;
    slaveId: number;
    startAddr: number;
    qtyOrVal: number;
    configGeneration: number;
    connectionEpoch: number;
    createdAtMs: number;
    txSeq?: number;
    settled: boolean;
  },
  incoming: ReadRequestSpec,
): boolean {
  if (active.fc !== 3 || active.settled) return false;
  if (active.deviceId !== incoming.deviceId) return false;
  if (active.physicalBusKey !== incoming.physicalBusKey) return false;
  if (active.slaveId !== incoming.slaveAddress) return false;
  if (active.configGeneration !== incoming.configGeneration) return false;
  if (active.connectionEpoch !== incoming.connectionEpoch) return false;
  // Pre-write read must NEVER satisfy a post-write read/verification (monotonic txSeq + timestamp)
  if (
    active.txSeq !== undefined &&
    incoming.lastWriteSeq !== undefined &&
    active.txSeq < incoming.lastWriteSeq
  ) {
    return false;
  }
  if (active.createdAtMs < incoming.lastWriteAtMs) return false;
  // Active read must completely cover the requested range (partial overlap rejected)
  return (
    incoming.startAddr >= active.startAddr &&
    incoming.startAddr + incoming.qty <= active.startAddr + active.qtyOrVal
  );
}
