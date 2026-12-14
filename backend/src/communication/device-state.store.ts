import { Device } from '../devices/entities/device.entity';
import {
  DeviceAvailability,
  resolveCanonicalBusKey,
  resolveCanonicalTopicId,
} from './device-runtime-state';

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
  validity: RegisterValidity[];
  registerObservedAtMs: number[];
  lastSuccessAtMs: number | null;
  lastAttemptAtMs: number | null;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  stateRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  lastObservationSeq: number;
  dirty: boolean;
  persistedRevision: number;
  lastPersistedAtMs: number | null;
  pendingWriteCount: number;
  persistenceInFlight: boolean;
  persistenceError: string | null;
  persistenceRetryCount: number;
  persistenceTimer: NodeJS.Timeout | null;
  deleted: boolean;
}

export interface DeviceStateSnapshot {
  deviceId: string;
  registers: number[];
  validity: RegisterValidity[];
  registerObservedAtMs: number[];
  stateRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  lastSuccessAtMs: number | null;
  dataAgeMs: number | null;
  isStale: boolean;
  availability: DeviceAvailability;
  connectionStatus: 'Connected' | 'Not Connected';
  persistedRevision: number;
  persistencePending: boolean;
  persistenceError: string | null;
}

export interface DeviceStateChangeEvent {
  deviceId: string;
  stateRevision: number;
  sessionEpoch: number;
  configGeneration: number;
  changedAddresses: number[];
  changedValues: Record<number, number>;
  availability: DeviceAvailability;
  observationAtMs: number | null;
  persistedRevision: number;
  persistenceStatus: 'clean' | 'pending' | 'persisted' | 'error';
}

export type PersistDeviceFn = (
  deviceId: string,
  patch: { holdingRegisters: number[]; connectionStatus: string },
) => Promise<void>;

export class DeviceStateStore {
  private readonly states = new Map<string, AuthoritativeDeviceState>();
  private readonly sessionEpoch = Date.now();
  private observationSeq = 0;
  private readonly listeners = new Set<(ev: DeviceStateChangeEvent) => void>();
  private readonly maxListeners = 64;
  private readonly maxPersistenceRetries = 10;
  private readonly batchWindowMs: number;
  private persister: PersistDeviceFn | null = null;
  private shuttingDown = false;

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

  onStateChange(listener: (ev: DeviceStateChangeEvent) => void): () => void {
    if (this.listeners.size >= this.maxListeners) {
      throw new Error('Maximum state-change listeners reached');
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(state: AuthoritativeDeviceState, changedAddresses: number[], status: DeviceStateChangeEvent['persistenceStatus']) {
    if (this.listeners.size === 0) return;
    const changedValues: Record<number, number> = {};
    for (const addr of changedAddresses) {
      changedValues[addr] = state.registers[addr];
    }
    const ev: DeviceStateChangeEvent = {
      deviceId: state.deviceId,
      stateRevision: state.stateRevision,
      sessionEpoch: state.sessionEpoch,
      configGeneration: state.configGeneration,
      changedAddresses: [...changedAddresses],
      changedValues,
      availability: state.availability,
      observationAtMs: state.lastSuccessAtMs,
      persistedRevision: state.persistedRevision,
      persistenceStatus: status,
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
    const existing = this.states.get(dev.id);
    if (existing && !existing.deleted) {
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

    const state: AuthoritativeDeviceState = {
      deviceId: dev.id,
      topicDeviceId: resolveCanonicalTopicId(dev.topicDeviceId, dev.macAddress, dev.id),
      physicalBusKey: resolveCanonicalBusKey(dev.topicDeviceId, dev.macAddress, dev.id),
      slaveAddress: Number(dev.slaveAddress) || 1,
      registers,
      validity,
      registerObservedAtMs: observedAt,
      lastSuccessAtMs: null,
      lastAttemptAtMs: null,
      availability: dev.isEnabled === false ? 'disabled' : 'initializing',
      connectionStatus: dev.connectionStatus === 'Connected' ? 'Connected' : 'Not Connected',
      stateRevision: 1,
      sessionEpoch: this.sessionEpoch,
      configGeneration,
      lastObservationSeq: 0,
      dirty: false,
      persistedRevision: 1,
      lastPersistedAtMs: null,
      pendingWriteCount: 0,
      persistenceInFlight: false,
      persistenceError: null,
      persistenceRetryCount: 0,
      persistenceTimer: null,
      deleted: false,
    };
    this.states.set(dev.id, state);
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

    return {
      deviceId: st.deviceId,
      registers: [...st.registers],
      validity: [...st.validity],
      registerObservedAtMs: [...st.registerObservedAtMs],
      stateRevision: st.stateRevision,
      sessionEpoch: st.sessionEpoch,
      configGeneration: st.configGeneration,
      lastSuccessAtMs: st.lastSuccessAtMs,
      dataAgeMs,
      isStale,
      availability: st.availability,
      connectionStatus: st.connectionStatus,
      persistedRevision: st.persistedRevision,
      persistencePending: st.dirty || st.persistenceInFlight,
      persistenceError: st.persistenceError,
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
    const maxLen = Math.min(params.values.length, 1000 - params.startAddr);
    for (let i = 0; i < maxLen; i++) {
      const raw = Number(params.values[i]);
      if (!Number.isFinite(raw)) continue;
      const clamped = Math.min(65535, Math.max(0, Math.trunc(raw)));
      const addr = params.startAddr + i;
      if (st.registers[addr] !== clamped) {
        st.registers[addr] = clamped;
        changedAddresses.push(addr);
      }
      st.validity[addr] = 'observed';
      st.registerObservedAtMs[addr] = nowMs;
    }

    const statusChanged = st.connectionStatus !== 'Connected';
    st.connectionStatus = 'Connected';
    st.availability = 'online';

    if (changedAddresses.length > 0 || statusChanged) {
      st.stateRevision += 1;
      st.dirty = true;
      this.schedulePersistence(st);
    }
    this.emitChange(st, changedAddresses, st.dirty ? 'pending' : 'clean');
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

    if (changedAddresses.length > 0 || statusChanged) {
      st.stateRevision += 1;
      st.dirty = true;
      this.schedulePersistence(st);
    }
    this.emitChange(st, changedAddresses, st.dirty ? 'pending' : 'clean');
    return { changedAddresses, stateRevision: st.stateRevision };
  }

  /**
   * Applies local/offline register mutations (e.g. non-MQTT local edit or slot settings sync)
   * atomically without clobbering concurrent polling updates on other addresses.
   */
  applyLocalRegisterPatch(deviceId: string, patches: Record<number, number>): number[] {
    const st = this.states.get(deviceId);
    if (!st || st.deleted) return [];
    const changed: number[] = [];
    for (const [k, raw] of Object.entries(patches)) {
      const addr = Number(k);
      const val = Number(raw);
      if (!Number.isInteger(addr) || addr < 0 || addr >= 1000 || !Number.isFinite(val)) continue;
      const clamped = Math.min(65535, Math.max(0, Math.trunc(val)));
      if (st.registers[addr] !== clamped) {
        st.registers[addr] = clamped;
        changed.push(addr);
      }
      st.validity[addr] = 'persisted';
    }
    if (changed.length > 0) {
      st.stateRevision += 1;
      st.dirty = true;
      this.schedulePersistence(st);
      this.emitChange(st, changed, 'pending');
    }
    return changed;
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
    if (this.shuttingDown || st.deleted || !this.persister || !st.dirty) return;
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
  }

  async flushDeviceState(deviceId: string): Promise<boolean> {
    const st = this.states.get(deviceId);
    if (!st || st.deleted || !this.persister) return false;
    if (!st.dirty) return true;
    if (st.persistenceInFlight) return false;

    const targetRevision = st.stateRevision;
    const targetConfigGen = st.configGeneration;
    const snapshotRegs = [...st.registers];
    const snapshotConn = st.connectionStatus;

    st.persistenceInFlight = true;
    try {
      await this.persister(deviceId, {
        holdingRegisters: snapshotRegs,
        connectionStatus: snapshotConn,
      });

      const current = this.states.get(deviceId);
      if (!current || current.deleted || current.configGeneration !== targetConfigGen) {
        st.persistenceInFlight = false;
        return false;
      }

      current.persistedRevision = Math.max(current.persistedRevision, targetRevision);
      current.lastPersistedAtMs = Date.now();
      current.persistenceError = null;
      current.persistenceRetryCount = 0;
      current.dirty = current.stateRevision > current.persistedRevision;
      current.persistenceInFlight = false;

      if (current.dirty && !this.shuttingDown) {
        this.schedulePersistence(current, true);
      } else {
        this.emitChange(current, [], 'persisted');
      }
      return true;
    } catch (err) {
      const current = this.states.get(deviceId);
      if (current && !current.deleted) {
        current.persistenceInFlight = false;
        current.dirty = true;
        current.persistenceError = err instanceof Error ? err.message : String(err);
        current.persistenceRetryCount += 1;
        this.emitChange(current, [], 'error');

        if (!this.shuttingDown && current.persistenceRetryCount <= this.maxPersistenceRetries) {
          const retryDelay = Math.min(
            10000,
            100 * Math.pow(2, Math.min(5, current.persistenceRetryCount - 1)),
          );
          current.persistenceTimer = setTimeout(() => {
            current.persistenceTimer = null;
            void this.flushDeviceState(deviceId);
          }, retryDelay);
        }
      }
      return false;
    }
  }

  async flushAllDirtyOnShutdown(timeoutMs = 1500): Promise<{ flushed: number; remainingDirty: number }> {
    this.shuttingDown = true;
    for (const st of this.states.values()) {
      if (st.persistenceTimer) {
        clearTimeout(st.persistenceTimer);
        st.persistenceTimer = null;
      }
    }

    const dirtyIds = Array.from(this.states.values())
      .filter((s) => s.dirty && !s.deleted)
      .map((s) => s.deviceId);
    if (dirtyIds.length === 0) return { flushed: 0, remainingDirty: 0 };

    let flushed = 0;
    const work = Promise.all(
      dirtyIds.map(async (id) => {
        const ok = await this.flushDeviceState(id);
        if (ok) flushed += 1;
      }),
    );
    await Promise.race([
      work,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);

    const remainingDirty = Array.from(this.states.values()).filter((s) => s.dirty && !s.deleted).length;
    return { flushed, remainingDirty };
  }

  getMetricsSummary() {
    let dirtyDevices = 0;
    let persistenceErrors = 0;
    for (const st of this.states.values()) {
      if (st.dirty) dirtyDevices += 1;
      if (st.persistenceError) persistenceErrors += 1;
    }
    return {
      trackedStateDevices: this.states.size,
      dirtyDevices,
      persistenceErrors,
      sessionEpoch: this.sessionEpoch,
    };
  }
}
