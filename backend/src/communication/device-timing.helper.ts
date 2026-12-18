import { BadRequestException } from '@nestjs/common';

export interface DeviceTimingConfig {
  pollResponseTimeoutMs?: number | null;
  lateResponseGraceMs?: number | null;
  pollingIntervalMs?: number | null;
  offlineRecoveryIntervalMs?: number | null;
  manualReadTimeoutMs?: number | null;
  writeAckTimeoutMs?: number | null;
  writeVerificationTimeoutMs?: number | null;
}

export interface EffectiveDeviceTiming {
  pollResponseTimeoutMs: number;
  lateResponseGraceMs: number;
  hardResponseDeadlineMs: number;
  pollingIntervalMs: number;
  offlineRecoveryIntervalMs: number;
  manualReadTimeoutMs: number;
  writeAckTimeoutMs: number;
  writeVerificationTimeoutMs: number;
  sources: {
    pollResponseTimeoutMs: 'slave' | 'master' | 'global';
    lateResponseGraceMs: 'slave' | 'master' | 'global';
    pollingIntervalMs: 'slave' | 'master' | 'global';
    offlineRecoveryIntervalMs: 'slave' | 'master' | 'global';
    manualReadTimeoutMs: 'slave' | 'master' | 'global';
    writeAckTimeoutMs: 'slave' | 'master' | 'global';
    writeVerificationTimeoutMs: 'slave' | 'master' | 'global';
  };
}

function checkIntBound(
  name: string,
  val: unknown,
  min: number,
  max: number,
): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw new BadRequestException(
      `${name} must be an integer between ${min} and ${max} ms (or null to inherit)`,
    );
  }
  return num;
}

export function validateDeviceTimingInput(dto: Record<string, any>): DeviceTimingConfig {
  return {
    pollResponseTimeoutMs: checkIntBound('pollResponseTimeoutMs', dto.pollResponseTimeoutMs, 500, 60000),
    lateResponseGraceMs: checkIntBound('lateResponseGraceMs', dto.lateResponseGraceMs, 0, 15000),
    pollingIntervalMs: checkIntBound('pollingIntervalMs', dto.pollingIntervalMs, 100, 300000),
    offlineRecoveryIntervalMs: checkIntBound('offlineRecoveryIntervalMs', dto.offlineRecoveryIntervalMs, 1000, 300000),
    manualReadTimeoutMs: checkIntBound('manualReadTimeoutMs', dto.manualReadTimeoutMs, 500, 60000),
    writeAckTimeoutMs: checkIntBound('writeAckTimeoutMs', dto.writeAckTimeoutMs, 500, 60000),
    writeVerificationTimeoutMs: checkIntBound('writeVerificationTimeoutMs', dto.writeVerificationTimeoutMs, 500, 60000),
  };
}

export function resolveEffectiveDeviceTiming(
  dev: DeviceTimingConfig & { fetchingInterval?: number | null },
  masterDefault?: DeviceTimingConfig | null,
  globalDefaults?: Partial<EffectiveDeviceTiming>,
): EffectiveDeviceTiming {
  const isTest = process.env.NODE_ENV === 'test';
  const gPoll = globalDefaults?.pollResponseTimeoutMs ?? Number(process.env.POLL_TIMEOUT_MS || (isTest ? 6000 : 10000));
  const gGrace = globalDefaults?.lateResponseGraceMs ?? Number(process.env.LATE_RESPONSE_GRACE_MS ?? (isTest ? 0 : 2000));
  const gInterval = globalDefaults?.pollingIntervalMs ?? (Number(dev.fetchingInterval) > 0 ? Number(dev.fetchingInterval) : 2000);
  const gOffline = globalDefaults?.offlineRecoveryIntervalMs ?? Number(process.env.OFFLINE_RECOVERY_MS || 15000);
  const gManual = globalDefaults?.manualReadTimeoutMs ?? gPoll;
  const gWriteAck = globalDefaults?.writeAckTimeoutMs ?? Number(process.env.WRITE_TIMEOUT_MS || (isTest ? 5000 : 8000));
  const gWriteVer = globalDefaults?.writeVerificationTimeoutMs ?? gPoll;

  const pick = (
    sVal: number | null | undefined,
    mVal: number | null | undefined,
    gVal: number,
  ): { value: number; source: 'slave' | 'master' | 'global' } => {
    if (sVal !== null && sVal !== undefined && Number.isFinite(Number(sVal))) {
      return { value: Number(sVal), source: 'slave' };
    }
    if (mVal !== null && mVal !== undefined && Number.isFinite(Number(mVal))) {
      return { value: Number(mVal), source: 'master' };
    }
    return { value: gVal, source: 'global' };
  };

  const poll = pick(dev.pollResponseTimeoutMs, masterDefault?.pollResponseTimeoutMs, gPoll);
  const grace = pick(dev.lateResponseGraceMs, masterDefault?.lateResponseGraceMs, gGrace);
  const interval = pick(dev.pollingIntervalMs, masterDefault?.pollingIntervalMs, gInterval);
  const offline = pick(dev.offlineRecoveryIntervalMs, masterDefault?.offlineRecoveryIntervalMs, gOffline);
  const manual = pick(dev.manualReadTimeoutMs, masterDefault?.manualReadTimeoutMs, gManual);
  const wAck = pick(dev.writeAckTimeoutMs, masterDefault?.writeAckTimeoutMs, gWriteAck);
  const wVer = pick(dev.writeVerificationTimeoutMs, masterDefault?.writeVerificationTimeoutMs, gWriteVer);

  return {
    pollResponseTimeoutMs: poll.value,
    lateResponseGraceMs: grace.value,
    hardResponseDeadlineMs: poll.value + grace.value,
    pollingIntervalMs: interval.value,
    offlineRecoveryIntervalMs: offline.value,
    manualReadTimeoutMs: manual.value,
    writeAckTimeoutMs: wAck.value,
    writeVerificationTimeoutMs: wVer.value,
    sources: {
      pollResponseTimeoutMs: poll.source,
      lateResponseGraceMs: grace.source,
      pollingIntervalMs: interval.source,
      offlineRecoveryIntervalMs: offline.source,
      manualReadTimeoutMs: manual.source,
      writeAckTimeoutMs: wAck.source,
      writeVerificationTimeoutMs: wVer.source,
    },
  };
}
