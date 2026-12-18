import { Device } from '../devices/entities/device.entity';
import {
  EffectiveDeviceTiming,
  resolveEffectiveDeviceTiming,
} from './device-timing.helper';

export type DeviceAvailability =
  | 'initializing'
  | 'online'
  | 'slow'
  | 'degraded'
  | 'stale'
  | 'offline'
  | 'recovering'
  | 'disabled';

export interface RangePollIntent {
  active: boolean;
  startAddress: number;
  count: number;
  intervalMs: number;
  configGeneration: number;
  stoppedByUser: boolean;
}

export interface DeviceRuntimeState {
  deviceId: string;
  topicDeviceId: string;
  physicalBusKey: string;
  slaveAddress: number;
  baudrate: number;
  dataBits: number;
  parity: number;
  stopBits: number;
  dataAddress: number;
  registerCount: number;
  fetchingIntervalMs: number;
  effectiveIntervalMs: number;
  autoPolling: boolean;
  isEnabled: boolean;
  nextPollAtMs: number;
  lastAttemptAtMs: number | null;
  lastSuccessAtMs: number | null;
  lastResponseAtMs: number | null;
  lastLatencyMs: number | null;
  averageRttMs: number | null;
  consecutiveTimeouts: number;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  totalRequests: number;
  totalValidResponses: number;
  totalHardTimeouts: number;
  totalLateResponses: number;
  totalCrcErrors: number;
  backoffMultiplier: number;
  currentRecoveryIntervalMs: number | null;
  nextRecoveryAtMs: number | null;
  lastErrorCode: string | null;
  effectiveTiming: EffectiveDeviceTiming;
  availability: DeviceAvailability;
  configGeneration: number;
  pollPending: boolean;
  rangePollIntent: RangePollIntent | null;
}

/**
 * Normalizes a MAC-like string to uppercase hex without separators, or returns null
 * if the value is a custom non-MAC topic identifier (e.g. "SE-20260821053").
 */
export function extractNormalizedMac(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  const stripped = trimmed.startsWith('WM_') ? trimmed.slice(3) : trimmed;
  const hexOnly = stripped.replace(/[:\-.\s]/g, '');
  if (/^[0-9A-F]{12}$/.test(hexOnly)) {
    return hexOnly;
  }
  return null;
}

/**
 * Resolves the MQTT topic root for a device without mutating existing custom topic IDs.
 */
export function resolveCanonicalTopicId(
  topicDeviceId?: string | null,
  macAddress?: string | null,
  fallbackId = '',
): string {
  if (topicDeviceId && topicDeviceId.trim().length > 0) {
    return topicDeviceId.trim();
  }
  if (macAddress && macAddress.trim().length > 0) {
    const normMac = extractNormalizedMac(macAddress);
    return normMac ? `WM_${normMac}` : macAddress.trim();
  }
  return fallbackId;
}

/**
 * Canonical physical bus key used internally for bus locking and duplicate detection.
 * Preserves custom non-MAC topic IDs while unifying MAC casing/separators.
 */
export function resolveCanonicalBusKey(
  topicDeviceId?: string | null,
  macAddress?: string | null,
  fallbackId = '',
): string {
  const tid = resolveCanonicalTopicId(topicDeviceId, macAddress, fallbackId);
  const macFromTid = extractNormalizedMac(tid);
  if (macFromTid) return `mac:${macFromTid}`;
  const macFromAttr = extractNormalizedMac(macAddress);
  if (!topicDeviceId?.trim() && macFromAttr) return `mac:${macFromAttr}`;
  return `topic:${tid}`;
}

export function buildDeviceRuntimeState(
  prev: DeviceRuntimeState | undefined,
  dev: Device,
  nowMs: number,
  initialJitterMaxMs = 5000,
): DeviceRuntimeState {
  const topicDeviceId = resolveCanonicalTopicId(
    dev.topicDeviceId,
    dev.macAddress,
    dev.id,
  );
  const physicalBusKey = resolveCanonicalBusKey(
    dev.topicDeviceId,
    dev.macAddress,
    dev.id,
  );
  const slaveAddress = Number(dev.slaveAddress) || 1;
  const baudrate = Number(dev.baudrate) || 9600;
  const dataBits = Number(dev.dataBits) || 8;
  const parity = Number(dev.parity) || 0;
  const stopBits = Number(dev.stopBits) || 1;
  const dataAddress = Number(dev.dataAddress) || 150;
  const registerCount = Math.min(125, Math.max(1, Number(dev.registerCount) || 79));
  const effectiveTiming = resolveEffectiveDeviceTiming(dev);
  const fetchingIntervalMs = Math.max(50, effectiveTiming.pollingIntervalMs || Number(dev.fetchingInterval) || 10000);
  const autoPolling = Boolean(dev.autoPolling);
  const isEnabled = dev.isEnabled !== false && !dev.deletedAt;

  const configChanged =
    !prev ||
    prev.topicDeviceId !== topicDeviceId ||
    prev.slaveAddress !== slaveAddress ||
    prev.baudrate !== baudrate ||
    prev.dataBits !== dataBits ||
    prev.parity !== parity ||
    prev.stopBits !== stopBits ||
    prev.dataAddress !== dataAddress ||
    prev.registerCount !== registerCount;

  const dbGen = Number((dev as any).configGeneration) || 1;
  const runtimeGen = prev
    ? configChanged
      ? prev.configGeneration + 1
      : prev.configGeneration
    : 1;
  const configGeneration = Math.max(dbGen, runtimeGen);

  const jitterCap = Math.max(0, Math.min(fetchingIntervalMs, initialJitterMaxMs));
  const jitter = prev ? 0 : Math.floor(Math.random() * (jitterCap + 1));

  let availability: DeviceAvailability = prev?.availability ?? 'initializing';
  if (!isEnabled) {
    availability = 'disabled';
  } else if (prev?.availability === 'disabled') {
    availability = 'initializing';
  }

  return {
    deviceId: dev.id,
    topicDeviceId,
    physicalBusKey,
    slaveAddress,
    baudrate,
    dataBits,
    parity,
    stopBits,
    dataAddress,
    registerCount,
    fetchingIntervalMs,
    effectiveIntervalMs: prev?.effectiveIntervalMs ?? fetchingIntervalMs,
    autoPolling,
    isEnabled,
    nextPollAtMs: prev && !configChanged ? prev.nextPollAtMs : nowMs + jitter,
    lastAttemptAtMs: prev?.lastAttemptAtMs ?? null,
    lastSuccessAtMs: prev?.lastSuccessAtMs ?? null,
    lastResponseAtMs: prev?.lastResponseAtMs ?? null,
    lastLatencyMs: prev?.lastLatencyMs ?? null,
    averageRttMs: prev?.averageRttMs ?? null,
    consecutiveTimeouts: configChanged ? 0 : (prev?.consecutiveTimeouts ?? 0),
    consecutiveFailures: configChanged ? 0 : (prev?.consecutiveFailures ?? 0),
    consecutiveSuccesses: configChanged ? 0 : (prev?.consecutiveSuccesses ?? 0),
    totalRequests: prev?.totalRequests ?? 0,
    totalValidResponses: prev?.totalValidResponses ?? 0,
    totalHardTimeouts: prev?.totalHardTimeouts ?? 0,
    totalLateResponses: prev?.totalLateResponses ?? 0,
    totalCrcErrors: prev?.totalCrcErrors ?? 0,
    backoffMultiplier: configChanged ? 1 : (prev?.backoffMultiplier ?? 1),
    currentRecoveryIntervalMs: configChanged ? null : (prev?.currentRecoveryIntervalMs ?? null),
    nextRecoveryAtMs: configChanged ? null : (prev?.nextRecoveryAtMs ?? null),
    lastErrorCode: configChanged ? null : (prev?.lastErrorCode ?? null),
    effectiveTiming,
    availability,
    configGeneration,
    pollPending: false,
    rangePollIntent:
      configChanged && prev?.rangePollIntent
        ? null
        : (prev?.rangePollIntent ?? null),
  };
}
