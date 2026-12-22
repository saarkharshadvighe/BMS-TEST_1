import { DeviceRuntimeState } from './device-runtime-state';

/**
 * Selects the next due eligible slave on a physical bus using fair round-robin
 * rotation starting after `lastPolledDeviceId`. Ensures a high-frequency slave
 * cannot starve slower due slaves on the same RS485 bus.
 */
export function selectNextDueDevice(
  devices: DeviceRuntimeState[],
  nowMs: number,
  lastPolledDeviceId: string | null,
): DeviceRuntimeState | null {
  const eligible = devices
    .filter(
      (d) =>
        d.isEnabled &&
        d.autoPolling &&
        !d.pollPending &&
        !d.rangePollIntent?.active &&
        d.nextPollAtMs <= nowMs,
    )
    .sort(
      (a, b) =>
        a.slaveAddress - b.slaveAddress ||
        a.deviceId.localeCompare(b.deviceId),
    );

  if (eligible.length === 0) return null;
  if (!lastPolledDeviceId || eligible.length === 1) return eligible[0];

  const lastDev = devices.find((d) => d.deviceId === lastPolledDeviceId);
  if (!lastDev) {
    const afterById = eligible.findIndex(
      (d) => d.deviceId.localeCompare(lastPolledDeviceId) > 0,
    );
    return afterById >= 0 ? eligible[afterById] : eligible[0];
  }

  const afterIdx = eligible.findIndex(
    (d) =>
      d.slaveAddress > lastDev.slaveAddress ||
      (d.slaveAddress === lastDev.slaveAddress &&
        d.deviceId.localeCompare(lastDev.deviceId) > 0),
  );
  return afterIdx >= 0 ? eligible[afterIdx] : eligible[0];
}

/**
 * Advances `nextPollAtMs` from `nowMs` (never from a stale past timestamp),
 * preventing catch-up request bursts after bus contention or offline recovery.
 * Applies bounded hysteresis adaptation when P95 latency or bus utilization
 * warrants spacing, without modifying explicit user-configured fetchingIntervalMs.
 */
export function computeNextDueTimeMs(
  state: DeviceRuntimeState,
  nowMs: number,
  wireFloorMs: number,
  maxBackoffMs = 300000,
  busRecommendedIntervalMs?: number,
): number {
  if (
    (state.availability === 'offline' || state.availability === 'recovering') &&
    state.currentRecoveryIntervalMs &&
    state.currentRecoveryIntervalMs > 0
  ) {
    const cap = state.effectiveTiming?.maxOfflineRecoveryIntervalMs ?? maxBackoffMs;
    const bounded = Math.max(wireFloorMs, Math.min(cap, state.currentRecoveryIntervalMs));
    state.effectiveIntervalMs = bounded;
    return nowMs + bounded;
  }
  const baseMs = Math.max(wireFloorMs, state.fetchingIntervalMs);
  let adaptiveBase = baseMs;
  if (
    state.rttSamplesMs &&
    state.rttSamplesMs.length >= 3 &&
    typeof state.p95RttMs === 'number' &&
    state.p95RttMs > baseMs * 0.7
  ) {
    adaptiveBase = Math.max(adaptiveBase, Math.min(maxBackoffMs, Math.round(state.p95RttMs * 1.5)));
  }
  if (busRecommendedIntervalMs && busRecommendedIntervalMs > adaptiveBase) {
    adaptiveBase = Math.min(maxBackoffMs, busRecommendedIntervalMs);
  }
  const effective = Math.min(maxBackoffMs, adaptiveBase * state.backoffMultiplier);
  state.effectiveIntervalMs = effective;
  return nowMs + effective;
}

export interface GatewayCapacityReport {
  slaveCount: number;
  enabledAutoPollCount: number;
  estimatedCycleMs: number;
  utilization: number;
  targetUtilization: number;
  overloaded: boolean;
  recommendedMinFetchingIntervalMs: number;
}

/**
 * Estimates physical RS485 bus utilization U = SUM(expectedServiceCostMs / intervalMs)
 * across all enabled auto-polling slaves on a gateway. Reserves capacity (default 70% target)
 * for manual reads, FC06 writes, verification, and offline recovery.
 */
export function computeGatewayCapacity(
  devices: DeviceRuntimeState[],
  opts?: {
    coldStartServiceMs?: number;
    interRequestDelayMs?: number;
    targetUtilization?: number;
  },
): GatewayCapacityReport {
  const coldStartServiceMs = opts?.coldStartServiceMs ?? 2500;
  const interRequestDelayMs = opts?.interRequestDelayMs ?? 300;
  const targetUtilization = opts?.targetUtilization ?? 0.7;

  const autoDevices = devices.filter((d) => d.isEnabled && d.autoPolling);
  if (autoDevices.length === 0) {
    return {
      slaveCount: devices.length,
      enabledAutoPollCount: 0,
      estimatedCycleMs: 0,
      utilization: 0,
      targetUtilization,
      overloaded: false,
      recommendedMinFetchingIntervalMs: 0,
    };
  }

  let estimatedCycleMs = 0;
  let utilization = 0;
  for (const d of autoDevices) {
    const isOffline = d.availability === 'offline' || d.availability === 'recovering';
    const serviceMs = isOffline
      ? Math.min(
          d.effectiveTiming?.hardResponseDeadlineMs ?? 8000,
          (d.effectiveTiming?.pollResponseTimeoutMs ?? 6000) + interRequestDelayMs,
        )
      : (d.p95RttMs ?? d.averageRttMs ?? coldStartServiceMs) + interRequestDelayMs;

    const reqIntervalMs = Math.max(
      100,
      isOffline && d.currentRecoveryIntervalMs
        ? d.currentRecoveryIntervalMs
        : d.fetchingIntervalMs,
    );
    estimatedCycleMs += isOffline ? Math.round(serviceMs * 0.25) : Math.round(serviceMs);
    utilization += serviceMs / reqIntervalMs;
  }

  const recommendedMinFetchingIntervalMs = Math.ceil(
    estimatedCycleMs / Math.max(0.1, targetUtilization),
  );

  return {
    slaveCount: devices.length,
    enabledAutoPollCount: autoDevices.length,
    estimatedCycleMs,
    utilization: Number(utilization.toFixed(3)),
    targetUtilization,
    overloaded: utilization > 1.0 || utilization > targetUtilization,
    recommendedMinFetchingIntervalMs,
  };
}

/**
 * Computes the delay until the earliest scheduled slave on a bus becomes due.
 */
export function nextBusWakeupDelayMs(
  devices: DeviceRuntimeState[],
  nowMs: number,
): number | null {
  let earliest: number | null = null;
  for (const d of devices) {
    if (!d.isEnabled || !d.autoPolling || d.rangePollIntent?.active) continue;
    if (earliest === null || d.nextPollAtMs < earliest) {
      earliest = d.nextPollAtMs;
    }
  }
  if (earliest === null) return null;
  return Math.max(5, earliest - nowMs);
}
