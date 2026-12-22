import { Device } from '../devices/entities/device.entity';
import {
  DeviceAvailability,
  resolveCanonicalBusKey,
  resolveCanonicalTopicId,
} from './device-runtime-state';
import {
  extractSlotSampleFromRegs,
  SensorIdentity,
  SensorQualityStatus,
  SensorValidationEngine,
  TankValidationProfile,
  ValidationDecision,
} from './sensor-validator';

export type RegisterValidity =
  | 'unknown'
  | 'persisted'
  | 'observed'
  | 'stale'
  | 'uncertain';

export interface AuthoritativeDeviceState {
  deviceId: string;
  topicDeviceId: string;
  physicalBusKey: string;
  slaveAddress: number;
  registers: number[];
  desiredRegisters: Record<number, number>;
  validity: RegisterValidity[];
  registerObservedAtMs: number[];
  lastSuccessAtMs: number | null;
  lastAttemptAtMs: number | null;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  stateRevision: number;
  metadataRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  lastObservationSeq: number;
  dirty: boolean;
  dirtyDesired: boolean;
  firstDirtyAtMs: number | null;
  persistedRevision: number;
  lastPersistedAtMs: number | null;
  pendingWriteCount: number;
  persistenceInFlight: boolean;
  persistenceError: string | null;
  persistenceErrorKind: 'recoverable' | 'permanent' | null;
  persistenceDegraded: boolean;
  persistenceRetryCount: number;
  persistenceTimer: NodeJS.Timeout | null;
  deleted: boolean;
}

export interface DeviceStateSnapshot {
  deviceId: string;
  registers: number[];
  desiredRegisters: Record<number, number>;
  validity: RegisterValidity[];
  registerObservedAtMs: number[];
  stateRevision: number;
  metadataRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  lastSuccessAtMs: number | null;
  dataAgeMs: number | null;
  isStale: boolean;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  slaveState?: 'UNVERIFIED' | 'ONLINE' | 'SUSPECT' | 'OFFLINE' | 'RECOVERING';
  dataQuality?: 'UNKNOWN' | 'VALID' | 'STALE' | 'INVALID' | 'UNAVAILABLE';
  persistedRevision: number;
  persistencePending: boolean;
  persistenceError: string | null;
  sensorValidation?: Record<number, {
    quality: SensorQualityStatus;
    acceptedAtMs: number | null;
    rejectionReason: string | null;
    anomalyType: string | null;
    latestRawValue1: number | null;
    latestRawPct: number | null;
    lastKnownGoodPct: number | null;
  }>;
}

export interface DeviceStateChangeEvent {
  deviceId: string;
  stateRevision: number;
  metadataRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  changedAddresses: number[];
  changedValues: Record<number, number>;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  isStale: boolean;
  observationAtMs: number | null;
  observedAddresses?: number[];
  persistedRevision: number;
  persistenceStatus: 'clean' | 'pending' | 'persisted' | 'error';
  persistenceError?: string | null;
  desiredRegisters?: Record<number, number>;
}

export interface PersistenceCommitGuard {
  expectedConfigGeneration: number;
  expectedPersistedRevision: number;
  nextStateRevision: number;
  flushObserved: boolean;
  flushDesired: boolean;
}

export type PersistDeviceFn = (
  deviceId: string,
  patch: {
    holdingRegisters?: number[];
    desiredRegisters?: Record<string, number>;
    connectionStatus?: string;
  },
  guard?: PersistenceCommitGuard,
) => Promise<boolean | void>;

export function classifyPersistenceError(err: unknown): 'recoverable' | 'permanent' {
  const msg = (err instanceof Error ? err.message : String(err)).toUpperCase();
  if (
    msg.includes('SQLITE_BUSY') ||
    msg.includes('SQLITE_LOCKED') ||
    msg.includes('EBUSY') ||
    msg.includes('TIMEOUT') ||
    msg.includes('LOCKED')
  ) {
    return 'recoverable';
  }
  if (
    msg.includes('SQLITE_READONLY') ||
    msg.includes('SQLITE_FULL') ||
    msg.includes('SQLITE_CORRUPT') ||
    msg.includes('SQLITE_NOTADB') ||
    msg.includes('SQLITE_CANTOPEN') ||
    msg.includes('NO SUCH TABLE') ||
    msg.includes('CLOSED')
  ) {
    return 'permanent';
  }
  return 'recoverable';
}

export class DeviceStateStore {
  private readonly states = new Map<string, AuthoritativeDeviceState>();
  private readonly sessionEpoch = Date.now();
  private observationSeq = 0;
  private readonly listeners = new Set<(ev: DeviceStateChangeEvent) => void>();
  public readonly sensorValidator = new SensorValidationEngine();
  private readonly sensorConfigs = new Map<string, Array<{ slotNumber: number; tankId: string; profile: TankValidationProfile }>>();
  private readonly sensorDecisions = new Map<string, Map<number, ValidationDecision>>();
  private readonly sensorEventListeners = new Set<(ev: {
    deviceId: string;
    tankId: string;
    sensorSlot: number;
    decision: ValidationDecision;
  }) => void>();
  private readonly maxListeners = 64;
  private readonly maxPersistenceRetries = Number(process.env.DB_MAX_PERSIST_RETRIES ?? 10);
  private readonly recoveryProbeMs = Number(process.env.DB_RECOVERY_PROBE_MS ?? 15000);
  private readonly batchWindowMs: number;
  private persister: PersistDeviceFn | null = null;
  private shuttingDown = false;
  private persistenceSuccesses = 0;
  private persistenceFailures = 0;
  private persistenceRetries = 0;
  private persistenceRetryExhaustions = 0;
  private persistenceRecoveries = 0;
  private stalePersistenceRejections = 0;
  private configGenerationConflicts = 0;
  private lastPersistenceLatencyMs = 0;

  constructor(batchWindowMs = Number(process.env.DB_PERSIST_BATCH_MS ?? 25)) {
    this.batchWindowMs = Math.max(0, batchWindowMs);
  }

  setPersister(fn: PersistDeviceFn) {
    this.persister = fn;
  }

  nextObservationSeq(): number {
    this.observationSeq += 1;
    return this.observationSeq;
  }

  onSensorValidation(
    listener: (ev: {
      deviceId: string;
      tankId: string;
      sensorSlot: number;
      decision: ValidationDecision;
    }) => void,
  ): () => void {
    this.sensorEventListeners.add(listener);
    return () => {
      this.sensorEventListeners.delete(listener);
    };
  }

  getValidatedSensorDecision(deviceId: string, slot: number): ValidationDecision | null {
    return this.sensorDecisions.get(deviceId)?.get(slot) ?? null;
  }

  configureDeviceSensors(dev: Device): void {
    const slots = Array.isArray((dev as any).sensorSlots) ? (dev as any).sensorSlots : [];
    const configured: Array<{ slotNumber: number; tankId: string; profile: TankValidationProfile }> = [];
    for (const s of slots) {
      if (!s || !s.connected) continue;
      const slotNumber = Number(s.slotNumber);
      if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 8) continue;
      const tankId = String(s.tankId || `${dev.id}::slot${slotNumber}`);
      const settings = s.settings || {};
      configured.push({
        slotNumber,
        tankId,
        profile: {
          capacityLiters: Number(s.capacityLiters) > 0 ? Number(s.capacityLiters) : null,
          tankHeightCm: Number(settings.tankHeightCm) > 0 ? Number(settings.tankHeightCm) : null,
          sensorMaxLimitCm: Number(settings.sensorMaxLimitCm) > 0 ? Number(settings.sensorMaxLimitCm) : null,
          maxFillRateLpm: Number(settings.maxFillRateLpm) > 0 ? Number(settings.maxFillRateLpm) : null,
          maxDrainRateLpm: Number(settings.maxDrainRateLpm) > 0 ? Number(settings.maxDrainRateLpm) : null,
          initSamplesRequired: Number(process.env.IPVDE_INIT_SAMPLES ?? 1),
        },
      });
    }
    this.sensorConfigs.set(dev.id, configured);
    const st = this.states.get(dev.id);
    if (st) {
      const nowMs = Date.now();
      const nowMono = performance.now();
      for (const c of configured) {
        this.sensorValidator.onAutoPollingStateChanged(
          { gatewayId: st.topicDeviceId, deviceId: dev.id, sensorSlot: c.slotNumber, tankId: c.tankId },
          Boolean(dev.autoPolling) && dev.isEnabled !== false,
          nowMs,
          nowMono,
        );
      }
    }
  }

  recordDeviceCommunicationFailure(deviceId: string, nowMs = Date.now(), nowMonoMs = performance.now()): void {
    const st = this.states.get(deviceId);
    const configured = this.sensorConfigs.get(deviceId);
    if (!st || !configured) return;
    for (const c of configured) {
      this.sensorValidator.recordCommunicationFailure(
        { gatewayId: st.topicDeviceId, deviceId, sensorSlot: c.slotNumber, tankId: c.tankId },
        nowMs,
        nowMonoMs,
      );
    }
  }

  onStateChange(listener: (ev: DeviceStateChangeEvent) => void): () => void {
    if (this.listeners.size >= this.maxListeners) {
      throw new Error('Maximum state-change listeners reached');
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(
    state: AuthoritativeDeviceState,
    changedAddresses: number[],
    status: DeviceStateChangeEvent['persistenceStatus'],
    observedAddresses?: number[],
  ) {
    if (this.listeners.size === 0) return;
    const changedValues: Record<number, number> = {};
    for (const addr of changedAddresses) {
      changedValues[addr] = state.registers[addr];
    }
    const isStale =
      state.availability === 'offline' ||
      state.availability === 'stale' ||
      state.lastSuccessAtMs === null;
    const ev: DeviceStateChangeEvent = {
      deviceId: state.deviceId,
      stateRevision: state.stateRevision,
      metadataRevision: state.metadataRevision,
      sessionEpoch: state.sessionEpoch,
      configGeneration: state.configGeneration,
      changedAddresses: [...changedAddresses],
      changedValues,
      availability: state.availability,
      connectionStatus: state.connectionStatus,
      isStale,
      observationAtMs: state.lastSuccessAtMs,
      observedAddresses: observedAddresses ?? (status === 'clean' || status === 'pending' ? [...changedAddresses] : []),
      persistedRevision: state.persistedRevision,
      persistenceStatus: status,
      persistenceError: state.persistenceError,
      desiredRegisters: Object.keys(state.desiredRegisters).length > 0 ? { ...state.desiredRegisters } : undefined,
    };
    for (const fn of this.listeners) {
      try {
        fn(ev);
      } catch {
        // Never allow listener errors to disrupt state mutations
      }
    }
  }

  initializeDeviceState(dev: Device, configGeneration = 1): AuthoritativeDeviceState {
    const effectiveGen = Math.max(Number((dev as any).configGeneration) || 1, configGeneration);
    const existing = this.states.get(dev.id);
    if (existing && !existing.deleted) {
      if (effectiveGen > existing.configGeneration) {
        existing.configGeneration = effectiveGen;
      }
      return existing;
    }

    const registers = new Array<number>(1000).fill(0);
    const validity = new Array<RegisterValidity>(1000).fill('unknown');
    const observedAt = new Array<number>(1000).fill(0);

    if (Array.isArray(dev.holdingRegisters)) {
      const len = Math.min(1000, dev.holdingRegisters.length);
      for (let i = 0; i < len; i++) {
        const v = Number(dev.holdingRegisters[i]);
        if (Number.isFinite(v)) {
          registers[i] = Math.min(65535, Math.max(0, Math.trunc(v)));
          // Persisted values from DB are NOT marked freshly observed on startup
          validity[i] = 'persisted';
        }
      }
    }

    const desiredRegisters: Record<number, number> = {};
    if (dev.desiredRegisters && typeof dev.desiredRegisters === 'object') {
      for (const [k, raw] of Object.entries(dev.desiredRegisters)) {
        const addr = Number(k);
        const val = Number(raw);
        if (Number.isInteger(addr) && addr >= 0 && addr < 1000 && Number.isFinite(val)) {
          desiredRegisters[addr] = Math.min(65535, Math.max(0, Math.trunc(val)));
        }
      }
    }

    const initialRev = Math.max(1, Number((dev as any).persistenceRevision) || 1);
    const state: AuthoritativeDeviceState = {
      deviceId: dev.id,
      topicDeviceId: resolveCanonicalTopicId(dev.topicDeviceId, dev.macAddress, dev.id),
      physicalBusKey: resolveCanonicalBusKey(dev.topicDeviceId, dev.macAddress, dev.id),
      slaveAddress: Number(dev.slaveAddress) || 1,
      registers,
      desiredRegisters,
      validity,
      registerObservedAtMs: observedAt,
      lastSuccessAtMs: null,
      lastAttemptAtMs: null,
      availability: dev.isEnabled === false ? 'disabled' : 'initializing',
      connectionStatus: dev.connectionStatus === 'Connected' ? 'Connected' : 'Not Connected',
      stateRevision: initialRev,
      metadataRevision: 1,
      sessionEpoch: this.sessionEpoch,
      configGeneration: effectiveGen,
      lastObservationSeq: 0,
      dirty: false,
      dirtyDesired: false,
      firstDirtyAtMs: null,
      persistedRevision: initialRev,
      lastPersistedAtMs: null,
      pendingWriteCount: 0,
      persistenceInFlight: false,
      persistenceError: null,
      persistenceErrorKind: null,
      persistenceDegraded: false,
      persistenceRetryCount: 0,
      persistenceTimer: null,
      deleted: false,
    };
    this.states.set(dev.id, state);
    this.configureDeviceSensors(dev);
    const configured = this.sensorConfigs.get(dev.id) ?? [];
    for (const c of configured) {
      const liveBase = 151 + (c.slotNumber - 1) * 10;
      if (
        validity[liveBase + 5] === 'persisted' &&
        (registers[liveBase + 2] !== 0 || registers[liveBase + 0] !== 0 || registers[liveBase + 5] !== 0)
      ) {
        this.sensorValidator.restorePersistedState(
          { gatewayId: state.topicDeviceId, deviceId: dev.id, sensorSlot: c.slotNumber, tankId: c.tankId },
          {
            value1: registers[liveBase + 0],
            fault: registers[liveBase + 1],
            connect: registers[liveBase + 2],
            distanceCm: registers[liveBase + 3],
            waterLevelCm: registers[liveBase + 4],
            waterLevelPct: registers[liveBase + 5],
            acceptedAtMs: 0,
            observationSeq: 0,
          },
        );
      }
    }
    return state;
  }

  getDeviceSnapshot(deviceId: string, expectedStaleAfterMs = 30000): DeviceStateSnapshot | null {
    const st = this.states.get(deviceId);
    if (!st || st.deleted) return null;
    const now = Date.now();
    const dataAgeMs = st.lastSuccessAtMs !== null ? Math.max(0, now - st.lastSuccessAtMs) : null;
    const isStale =
      st.availability === 'offline' ||
      st.availability === 'stale' ||
      dataAgeMs === null ||
      dataAgeMs > expectedStaleAfterMs;

    const hasAnyObserved = st.validity.some((v) => v === 'observed');
    const hasAnyPersisted = st.validity.some((v) => v === 'persisted' || v === 'stale');
    const slaveState: 'UNVERIFIED' | 'ONLINE' | 'SUSPECT' | 'OFFLINE' | 'RECOVERING' =
      st.lastSuccessAtMs === null && st.availability === 'initializing'
        ? 'UNVERIFIED'
        : st.availability === 'offline'
          ? 'OFFLINE'
          : st.availability === 'online'
            ? 'ONLINE'
            : st.availability === 'stale'
              ? 'SUSPECT'
              : 'RECOVERING';
    const dataQuality: 'UNKNOWN' | 'VALID' | 'STALE' | 'INVALID' | 'UNAVAILABLE' =
      !hasAnyObserved && !hasAnyPersisted
        ? 'UNKNOWN'
        : hasAnyObserved && !isStale && st.availability === 'online'
          ? 'VALID'
          : st.availability === 'offline'
            ? 'UNAVAILABLE'
            : 'STALE';

    const slotDecs = this.sensorDecisions.get(st.deviceId);
    const sensorValidation: DeviceStateSnapshot['sensorValidation'] = slotDecs && slotDecs.size > 0 ? {} : undefined;
    if (sensorValidation && slotDecs) {
      for (const [slotNum, dec] of slotDecs.entries()) {
        sensorValidation[slotNum] = {
          quality: dec.quality,
          acceptedAtMs: dec.lastKnownGood?.acceptedAtMs ?? null,
          rejectionReason: dec.accepted ? null : (dec.reasons.join('; ') || null),
          anomalyType: dec.anomalyType,
          latestRawValue1: dec.latestCandidate.value1,
          latestRawPct: dec.latestCandidate.waterLevelPct,
          lastKnownGoodPct: dec.lastKnownGood?.waterLevelPct ?? null,
        };
      }
    }

    return {
      deviceId: st.deviceId,
      registers: [...st.registers],
      desiredRegisters: { ...st.desiredRegisters },
      validity: [...st.validity],
      registerObservedAtMs: [...st.registerObservedAtMs],
      stateRevision: st.stateRevision,
      metadataRevision: st.metadataRevision,
      sessionEpoch: st.sessionEpoch,
      configGeneration: st.configGeneration,
      lastSuccessAtMs: st.lastSuccessAtMs,
      dataAgeMs,
      isStale,
      availability: st.availability,
      connectionStatus: st.connectionStatus,
      slaveState,
      dataQuality,
      persistedRevision: st.persistedRevision,
      persistencePending: st.dirty || st.persistenceInFlight,
      persistenceError: st.persistenceError,
      sensorValidation,
    };
  }

  /**
   * Synchronous atomic range merge for validated FC03 responses.
   * Rejects out-of-order observations and obsolete configGenerations.
   */
  applyReadResponse(params: {
    deviceId: string;
    startAddr: number;
    values: number[];
    configGeneration: number;
    observationSeq: number;
    nowMs?: number;
  }): { changedAddresses: number[]; stateRevision: number } | null {
    const st = this.states.get(params.deviceId);
    if (!st || st.deleted) return null;
    if (params.configGeneration !== st.configGeneration) return null;
    if (params.observationSeq <= st.lastObservationSeq) return null;
    if (!Number.isInteger(params.startAddr) || params.startAddr < 0 || params.startAddr >= 1000) {
      return null;
    }

    const nowMs = params.nowMs ?? Date.now();
    st.lastObservationSeq = params.observationSeq;
    st.lastSuccessAtMs = nowMs;
    st.lastAttemptAtMs = nowMs;

    const changedAddresses: number[] = [];
    const observedAddrs: number[] = [];
    const maxLen = Math.min(params.values.length, 1000 - params.startAddr);
    const prevRegs = [...st.registers];
    const prevValidity = [...st.validity];
    const prevObsAt = [...st.registerObservedAtMs];

    for (let i = 0; i < maxLen; i++) {
      const raw = Number(params.values[i]);
      if (!Number.isFinite(raw)) continue;
      const clamped = Math.min(65535, Math.max(0, Math.trunc(raw)));
      const addr = params.startAddr + i;
      observedAddrs.push(addr);
      if (st.registers[addr] !== clamped) {
        st.registers[addr] = clamped;
        changedAddresses.push(addr);
      }
      st.validity[addr] = 'observed';
      st.registerObservedAtMs[addr] = nowMs;
    }

    // IPVDE Phase 4: Validate configured sensor slots in 150..249 block;
    // preserve lastKnownGood and its original timestamp when a candidate is rejected.
    const configuredSlots = this.sensorConfigs.get(params.deviceId);
    if (configuredSlots && configuredSlots.length > 0 && params.startAddr <= 150 && params.startAddr + maxLen >= 157) {
      let decMap = this.sensorDecisions.get(params.deviceId);
      if (!decMap) {
        decMap = new Map();
        this.sensorDecisions.set(params.deviceId, decMap);
      }
      for (const cfg of configuredSlots) {
        const liveBase = 151 + (cfg.slotNumber - 1) * 10;
        if (liveBase + 5 >= params.startAddr + maxLen) continue;
        const sample = extractSlotSampleFromRegs(st.registers.slice(150, 250), cfg.slotNumber, nowMs, params.observationSeq);
        if (!sample) continue;
        const id: SensorIdentity = {
          gatewayId: st.topicDeviceId,
          deviceId: st.deviceId,
          sensorSlot: cfg.slotNumber,
          tankId: cfg.tankId,
        };
        const decision = this.sensorValidator.evaluate(id, sample, cfg.profile);
        decMap.set(cfg.slotNumber, decision);

        if (!decision.accepted) {
          // Restore lastKnownGood (or previous) in authoritative registers so rejected spikes never leak to UI
          const lkg = decision.lastKnownGood;
          for (let off = 0; off <= 5; off++) {
            const rAddr = liveBase + off;
            if (lkg) {
              const lkgArr = [lkg.value1, lkg.fault, lkg.connect, lkg.distanceCm, lkg.waterLevelCm, lkg.waterLevelPct];
              st.registers[rAddr] = lkgArr[off];
              st.validity[rAddr] = prevValidity[rAddr] === 'unknown' ? 'stale' : prevValidity[rAddr];
              st.registerObservedAtMs[rAddr] = lkg.acceptedAtMs > 0 ? lkg.acceptedAtMs : prevObsAt[rAddr];
            } else {
              st.registers[rAddr] = prevRegs[rAddr];
              st.validity[rAddr] = prevValidity[rAddr];
              st.registerObservedAtMs[rAddr] = prevObsAt[rAddr];
            }
            const cIdx = changedAddresses.indexOf(rAddr);
            if (cIdx >= 0 && st.registers[rAddr] === prevRegs[rAddr]) {
              changedAddresses.splice(cIdx, 1);
            }
          }
        }

        for (const fn of this.sensorEventListeners) {
          try {
            fn({ deviceId: params.deviceId, tankId: cfg.tankId, sensorSlot: cfg.slotNumber, decision });
          } catch {}
        }
      }
    }

    const statusChanged = st.connectionStatus !== 'Connected';
    st.connectionStatus = 'Connected';
    st.availability = 'online';

    const steadyFlushIntervalMs = Math.max(
      0,
      Number(process.env.STEADY_STATE_FLUSH_MS ?? 60000),
    );
    const steadyTimestampDue =
      st.lastPersistedAtMs === null ||
      nowMs - st.lastPersistedAtMs >= steadyFlushIntervalMs;

    if (changedAddresses.length > 0 || statusChanged || steadyTimestampDue) {
      st.stateRevision += 1;
      st.dirty = true;
      this.schedulePersistence(st);
    }
    this.emitChange(st, changedAddresses, st.dirty ? 'pending' : 'clean', observedAddrs);
    return { changedAddresses, stateRevision: st.stateRevision };
  }

  /**
   * Applies verified FC06 write outcome (or marks uncertain on unverified timeout).
   * Never fabricates an observed value when verification failed.
   */
  applyWriteOutcome(params: {
    deviceId: string;
    address: number;
    observedValue?: number;
    verified: boolean;
    configGeneration: number;
    observationSeq: number;
    nowMs?: number;
  }): { changedAddresses: number[]; stateRevision: number } | null {
    const st = this.states.get(params.deviceId);
    if (!st || st.deleted) return null;
    if (params.configGeneration !== st.configGeneration) return null;
    if (params.observationSeq <= st.lastObservationSeq) return null;
    if (!Number.isInteger(params.address) || params.address < 0 || params.address >= 1000) {
      return null;
    }

    const nowMs = params.nowMs ?? Date.now();
    st.lastObservationSeq = params.observationSeq;

    if (!params.verified || params.observedValue === undefined || !Number.isFinite(params.observedValue)) {
      st.validity[params.address] = 'uncertain';
      this.emitChange(st, [], st.dirty ? 'pending' : 'clean');
      return { changedAddresses: [], stateRevision: st.stateRevision };
    }

    const clamped = Math.min(65535, Math.max(0, Math.trunc(params.observedValue)));
    const changedAddresses: number[] = [];
    if (st.registers[params.address] !== clamped) {
      st.registers[params.address] = clamped;
      changedAddresses.push(params.address);
    }
    st.validity[params.address] = 'observed';
    st.registerObservedAtMs[params.address] = nowMs;
    st.lastSuccessAtMs = nowMs;

    const statusChanged = st.connectionStatus !== 'Connected';
    st.connectionStatus = 'Connected';
    st.availability = 'online';

    const steadyFlushIntervalMs = Math.max(
      0,
      Number(process.env.STEADY_STATE_FLUSH_MS ?? 60000),
    );
    const steadyTimestampDue =
      st.lastPersistedAtMs === null ||
      nowMs - st.lastPersistedAtMs >= steadyFlushIntervalMs;

    if (changedAddresses.length > 0 || statusChanged || steadyTimestampDue) {
      st.stateRevision += 1;
      st.dirty = true;
      this.schedulePersistence(st);
    }
    this.emitChange(st, changedAddresses, st.dirty ? 'pending' : 'clean', params.verified ? [params.address] : []);
    return { changedAddresses, stateRevision: st.stateRevision };
  }

  /**
   * Stores offline local desired configuration separately from observed hardware registers.
   * Never mutates holdingRegisters, hardware validity, or observation timestamps.
   */
  applyLocalDesiredConfig(deviceId: string, patches: Record<number, number>): number[] {
    const st = this.states.get(deviceId);
    if (!st || st.deleted) return [];
    const changed: number[] = [];
    for (const [k, raw] of Object.entries(patches)) {
      const addr = Number(k);
      const val = Number(raw);
      if (!Number.isInteger(addr) || addr < 0 || addr >= 1000 || !Number.isFinite(val)) continue;
      const clamped = Math.min(65535, Math.max(0, Math.trunc(val)));
      if (st.desiredRegisters[addr] !== clamped) {
        st.desiredRegisters[addr] = clamped;
        changed.push(addr);
      }
    }
    if (changed.length > 0) {
      st.metadataRevision += 1;
      st.dirtyDesired = true;
      if (st.firstDirtyAtMs === null) st.firstDirtyAtMs = Date.now();
      this.schedulePersistence(st);
      this.emitChange(st, [], 'pending');
    }
    return changed;
  }

  applyLocalRegisterPatch(deviceId: string, patches: Record<number, number>): number[] {
    return this.applyLocalDesiredConfig(deviceId, patches);
  }

  updateDeviceAvailability(
    deviceId: string,
    availability: DeviceAvailability,
    nowMs = Date.now(),
  ) {
    const st = this.states.get(deviceId);
    if (!st || st.deleted) return;
    st.availability = availability;
    st.lastAttemptAtMs = nowMs;

    if (availability === 'offline' || availability === 'stale') {
      for (let i = 0; i < 1000; i++) {
        if (st.validity[i] === 'observed') {
          st.validity[i] = 'stale';
        }
      }
      if (st.connectionStatus !== 'Not Connected') {
        st.connectionStatus = 'Not Connected';
        st.stateRevision += 1;
        st.dirty = true;
        this.schedulePersistence(st);
      }
      this.emitChange(st, [], st.dirty ? 'pending' : 'clean');
    } else {
      this.emitChange(st, [], st.dirty ? 'pending' : 'clean');
    }
  }

  onDeviceConfigUpdated(dev: Device, newConfigGeneration: number) {
    const st = this.states.get(dev.id);
    if (!st) {
      this.initializeDeviceState(dev, newConfigGeneration);
      return;
    }
    const nextBusKey = resolveCanonicalBusKey(dev.topicDeviceId, dev.macAddress, dev.id);
    const nextSlave = Number(dev.slaveAddress) || 1;
    const identityChanged = st.physicalBusKey !== nextBusKey || st.slaveAddress !== nextSlave;

    st.topicDeviceId = resolveCanonicalTopicId(dev.topicDeviceId, dev.macAddress, dev.id);
    st.physicalBusKey = nextBusKey;
    st.slaveAddress = nextSlave;
    st.configGeneration = newConfigGeneration;
    st.availability = dev.isEnabled === false ? 'disabled' : st.availability;

    if (identityChanged) {
      for (let i = 0; i < 1000; i++) {
        st.validity[i] = 'unknown';
        st.registerObservedAtMs[i] = 0;
      }
      st.lastSuccessAtMs = null;
      st.connectionStatus = 'Not Connected';
    }
  }

  removeDeviceState(deviceId: string) {
    const st = this.states.get(deviceId);
    if (!st) return;
    st.deleted = true;
    st.dirty = false;
    if (st.persistenceTimer) {
      clearTimeout(st.persistenceTimer);
      st.persistenceTimer = null;
    }
    this.states.delete(deviceId);
  }

  schedulePersistence(st: AuthoritativeDeviceState, immediate = false) {
    if (this.shuttingDown || st.deleted || !this.persister || (!st.dirty && !st.dirtyDesired)) return;
    if (st.firstDirtyAtMs === null) st.firstDirtyAtMs = Date.now();
    if (st.persistenceInFlight) return;
    if (st.persistenceTimer) {
      if (!immediate) return;
      clearTimeout(st.persistenceTimer);
      st.persistenceTimer = null;
    }
    const delay = immediate ? 0 : this.batchWindowMs;
    st.persistenceTimer = setTimeout(() => {
      st.persistenceTimer = null;
      void this.flushDeviceState(st.deviceId);
    }, delay);
    st.persistenceTimer.unref?.();
  }

  async flushDeviceState(deviceId: string): Promise<boolean> {
    const st = this.states.get(deviceId);
    if (!st || st.deleted || !this.persister) return false;
    if (!st.dirty && !st.dirtyDesired) return true;
    if (st.persistenceInFlight) return false;

    const targetRevision = st.stateRevision;
    const targetMetadataRevision = st.metadataRevision;
    const targetConfigGen = st.configGeneration;
    const flushObserved = st.dirty;
    const flushDesired = st.dirtyDesired;
    const snapshotRegs = flushObserved ? [...st.registers] : undefined;
    const snapshotConn = flushObserved ? st.connectionStatus : undefined;
    const snapshotDesired: Record<string, number> | undefined = flushDesired
      ? Object.fromEntries(Object.entries(st.desiredRegisters).map(([k, v]) => [String(k), v]))
      : undefined;

    st.persistenceInFlight = true;
    const startedMs = performance.now();
    try {
      const patch: {
        holdingRegisters?: number[];
        desiredRegisters?: Record<string, number>;
        connectionStatus?: string;
      } = {};
      if (snapshotRegs !== undefined) patch.holdingRegisters = snapshotRegs;
      if (snapshotConn !== undefined) patch.connectionStatus = snapshotConn;
      if (snapshotDesired !== undefined) patch.desiredRegisters = snapshotDesired;

      const committed = await this.persister(deviceId, patch, {
        expectedConfigGeneration: targetConfigGen,
        expectedPersistedRevision: st.persistedRevision,
        nextStateRevision: targetRevision,
        flushObserved,
        flushDesired,
      });
      this.lastPersistenceLatencyMs = Math.round((performance.now() - startedMs) * 100) / 100;

      const current = this.states.get(deviceId);
      if (committed === false || !current || current.deleted || current.configGeneration !== targetConfigGen) {
        if (current && current.configGeneration !== targetConfigGen) {
          this.configGenerationConflicts += 1;
        }
        this.stalePersistenceRejections += 1;
        st.persistenceInFlight = false;
        return false;
      }

      const wasDegradedOrRetrying = current.persistenceDegraded || current.persistenceRetryCount > 0;
      if (flushObserved) {
        current.persistedRevision = Math.max(current.persistedRevision, targetRevision);
      }
      current.lastPersistedAtMs = Date.now();
      current.persistenceError = null;
      current.persistenceErrorKind = null;
      current.persistenceDegraded = false;
      current.persistenceRetryCount = 0;
      current.dirty = current.stateRevision > current.persistedRevision;
      current.dirtyDesired = flushDesired
        ? current.metadataRevision > targetMetadataRevision
        : current.dirtyDesired;
      if (!current.dirty && !current.dirtyDesired) {
        current.firstDirtyAtMs = null;
      }
      current.persistenceInFlight = false;
      this.persistenceSuccesses += 1;
      if (wasDegradedOrRetrying) {
        this.persistenceRecoveries += 1;
      }

      if ((current.dirty || current.dirtyDesired) && !this.shuttingDown) {
        this.schedulePersistence(current, true);
      } else {
        this.emitChange(current, [], 'persisted');
      }
      return true;
    } catch (err) {
      this.persistenceFailures += 1;
      const current = this.states.get(deviceId);
      if (current && !current.deleted) {
        current.persistenceInFlight = false;
        if (flushObserved) current.dirty = true;
        if (flushDesired) current.dirtyDesired = true;
        current.persistenceError = err instanceof Error ? err.message : String(err);
        current.persistenceErrorKind = classifyPersistenceError(err);
        current.persistenceRetryCount += 1;
        this.emitChange(current, [], 'error');

        if (!this.shuttingDown) {
          if (
            current.persistenceErrorKind === 'recoverable' &&
            current.persistenceRetryCount <= this.maxPersistenceRetries
          ) {
            this.persistenceRetries += 1;
            const retryDelay = Math.min(
              10000,
              100 * Math.pow(2, Math.min(5, current.persistenceRetryCount - 1)),
            );
            current.persistenceTimer = setTimeout(() => {
              current.persistenceTimer = null;
              void this.flushDeviceState(deviceId);
            }, retryDelay);
            current.persistenceTimer.unref?.();
          } else {
            if (!current.persistenceDegraded) {
              this.persistenceRetryExhaustions += 1;
            }
            current.persistenceDegraded = true;
            // Bounded slow recovery probe so dirty state is never abandoned permanently
            current.persistenceTimer = setTimeout(() => {
              current.persistenceTimer = null;
              void this.flushDeviceState(deviceId);
            }, this.recoveryProbeMs);
            current.persistenceTimer.unref?.();
          }
        }
      }
      return false;
    }
  }

  clearTimers() {
    for (const st of this.states.values()) {
      if (st.persistenceTimer) {
        clearTimeout(st.persistenceTimer);
        st.persistenceTimer = null;
      }
    }
  }

  async flushAllDirtyOnShutdown(timeoutMs = 1500): Promise<{ flushed: number; remainingDirty: number }> {
    this.shuttingDown = true;
    this.clearTimers();

    const dirtyIds = Array.from(this.states.values())
      .filter((s) => (s.dirty || s.dirtyDesired) && !s.deleted)
      .map((s) => s.deviceId);
    if (dirtyIds.length === 0) return { flushed: 0, remainingDirty: 0 };

    let flushed = 0;
    const work = Promise.all(
      dirtyIds.map(async (id) => {
        const ok = await this.flushDeviceState(id);
        if (ok) flushed += 1;
      }),
    );
    let raceTimer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([
        work,
        new Promise<void>((resolve) => {
          raceTimer = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } finally {
      if (raceTimer) clearTimeout(raceTimer);
    }

    const remainingDirty = Array.from(this.states.values()).filter(
      (s) => (s.dirty || s.dirtyDesired) && !s.deleted,
    ).length;
    return { flushed, remainingDirty };
  }

  getMetricsSummary() {
    let dirtyDevices = 0;
    let pendingPersistence = 0;
    let persistenceErrors = 0;
    let degradedDevices = 0;
    let oldestDirtyAgeMs = 0;
    const now = Date.now();
    for (const st of this.states.values()) {
      if (st.dirty || st.dirtyDesired) {
        dirtyDevices += 1;
        if (st.firstDirtyAtMs !== null) {
          oldestDirtyAgeMs = Math.max(oldestDirtyAgeMs, now - st.firstDirtyAtMs);
        }
      }
      if (st.persistenceInFlight) pendingPersistence += 1;
      if (st.persistenceError) persistenceErrors += 1;
      if (st.persistenceDegraded) degradedDevices += 1;
    }
    return {
      trackedStateDevices: this.states.size,
      dirtyDevices,
      pendingPersistence,
      persistenceErrors,
      degradedDevices,
      databaseDegraded: degradedDevices > 0,
      persistenceSuccesses: this.persistenceSuccesses,
      persistenceFailures: this.persistenceFailures,
      persistenceRetries: this.persistenceRetries,
      persistenceRetryExhaustions: this.persistenceRetryExhaustions,
      persistenceRecoveries: this.persistenceRecoveries,
      stalePersistenceRejections: this.stalePersistenceRejections,
      configGenerationConflicts: this.configGenerationConflicts,
      oldestDirtyAgeMs,
      lastPersistenceLatencyMs: this.lastPersistenceLatencyMs,
      sessionEpoch: this.sessionEpoch,
    };
  }
}
