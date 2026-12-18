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
    .sort((a, b) => a.deviceId.localeCompare(b.deviceId));

  if (eligible.length === 0) return null;
  if (!lastPolledDeviceId || eligible.length === 1) return eligible[0];

  const afterIdx = eligible.findIndex(
    (d) => d.deviceId.localeCompare(lastPolledDeviceId) > 0,
  );
  return afterIdx >= 0 ? eligible[afterIdx] : eligible[0];
}

/**
 * Advances `nextPollAtMs` from `nowMs` (never from a stale past timestamp),
 * preventing catch-up request bursts after bus contention or offline recovery.
 */
export function computeNextDueTimeMs(
  state: DeviceRuntimeState,
  nowMs: number,
  wireFloorMs: number,
  maxBackoffMs = 120000,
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
  const effective = Math.min(maxBackoffMs, baseMs * state.backoffMultiplier);
  state.effectiveIntervalMs = effective;
  return nowMs + effective;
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
