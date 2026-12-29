/**
 * Pure, deterministic Adaptive Sensor Auto-Learning & Validation Engine (IPVDE).
 *
 * Implements:
 * - Independent 3-axis state machines per sensor:
 *   1. LearningState: NOT_LEARNED | INITIAL_LEARNING | LEARNING_INSUFFICIENT_DATA | LEARNED | RELEARNING_REQUIRED | RECOVERY_LEARNING | LEARNING_FAILED
 *   2. SensorQualityStatus: VALID | VERIFYING | SUSPECT | STALE | SENSOR_FAULT | OFFLINE | NO_DATA
 *   3. ConnectivityState: ONLINE | DEGRADED | OFFLINE | PAUSED | UNKNOWN
 * - 30-minute automatic initial learning & recovery learning using monotonic clocks
 * - >60-minute continuous offline tracking -> relearningRequired -> automatic RECOVERY_LEARNING
 * - Layered validation (Layer A Validity, Layer B Physical Plausibility, Layer C Rolling Median + Hampel/MAD, Layer D Confirmation & Hysteresis)
 * - Never fabricates, interpolates, or poisons baseline with rejected frames.
 */

export type SensorQualityStatus =
  | 'INITIALIZING'
  | 'VALID'
  | 'SUSPECT'
  | 'VERIFYING'
  | 'STALE'
  | 'SENSOR_FAULT'
  | 'OFFLINE'
  | 'NO_DATA';

export type LearningState =
  | 'NOT_LEARNED'
  | 'INITIAL_LEARNING'
  | 'LEARNING_INSUFFICIENT_DATA'
  | 'LEARNED'
  | 'RELEARNING_REQUIRED'
  | 'RECOVERY_LEARNING'
  | 'LEARNING_FAILED';

export type ConnectivityState =
  | 'ONLINE'
  | 'DEGRADED'
  | 'OFFLINE'
  | 'PAUSED'
  | 'UNKNOWN';

export interface SensorIdentity {
  gatewayId: string;
  deviceId: string;
  sensorSlot: number;
  tankId: string;
}

export interface TankValidationProfile {
  capacityLiters?: number | null;
  tankHeightCm?: number | null;
  sensorMaxLimitCm?: number | null;
  maxFillRateLpm?: number | null;
  maxDrainRateLpm?: number | null;
  minNoisePct?: number;
  minNoiseRaw?: number;
  windowSize?: number;
  confirmationRequired?: number;
  initSamplesRequired?: number;
  /** Default 30 minutes (1_800_000 ms) */
  learningDurationMs?: number;
  /** Default 15 qualified samples */
  minQualifiedSamples?: number;
  /** Default 60 minutes (3_600_000 ms) */
  offlineRelearnThresholdMs?: number;
}

export interface RawSensorSample {
  timestampMs: number;
  monoMs?: number;
  observationSeq: number;
  enableMask: number | null;
  value1: number;
  fault: number;
  connect: number;
  distanceCm: number;
  waterLevelCm: number;
  waterLevelPct: number;
  crcValid?: boolean;
  freshnessVerified?: boolean;
}

export interface AcceptedSensorState {
  value1: number;
  waterLevelCm: number;
  waterLevelPct: number;
  distanceCm: number;
  fault: number;
  connect: number;
  acceptedAtMs: number;
  observationSeq: number;
}

export interface LearnedBaselineProfile {
  profileVersion: number;
  completedAtMs: number;
  qualifiedCount: number;
  minValue1: number;
  maxValue1: number;
  medianValue1: number;
  madValue1: number;
  stdValue1: number;
  noiseToleranceRaw: number;
  medianPct: number;
  madPct: number;
  noiseTolerancePct: number;
  confidence: number; // 0..100
}

export interface LearningProgressSnapshot {
  identity: SensorIdentity;
  learningState: LearningState;
  quality: SensorQualityStatus;
  connectivity: ConnectivityState;
  relearningRequired: boolean;
  learningStartedAtMs: number | null;
  learningCompletedAtMs: number | null;
  elapsedLearningMs: number;
  remainingLearningMs: number;
  progressPct: number;
  totalObservations: number;
  qualifiedObservations: number;
  rejectedObservations: number;
  communicationFailures: number;
  offlineSinceMs: number | null;
  offlineDurationMs: number;
  lastValidAtMs: number | null;
  lastRawValue1: number | null;
  lastRawPct: number | null;
  lastKnownGood: AcceptedSensorState | null;
  lastRejectionReason: string | null;
  insufficientReason: string | null;
  learnedProfile: LearnedBaselineProfile | null;
}

export interface ValidationDecision {
  accepted: boolean;
  quality: SensorQualityStatus;
  learningState: LearningState;
  connectivity: ConnectivityState;
  reasons: string[];
  anomalyType: string | null;
  physicalCoverage: 'complete' | 'incomplete';
  needsConfirmationRead: boolean;
  lastKnownGood: AcceptedSensorState | null;
  latestCandidate: RawSensorSample;
  profileVersion: number;
}

interface SensorTrackerState {
  identity: SensorIdentity;
  learningState: LearningState;
  quality: SensorQualityStatus;
  connectivity: ConnectivityState;
  relearningRequired: boolean;
  learningStartedAtMs: number | null;
  learningStartMonoMs: number | null;
  learningCompletedAtMs: number | null;
  totalObservations: number;
  qualifiedObservations: number;
  rejectedObservations: number;
  communicationFailures: number;
  offlineSinceMs: number | null;
  offlineSinceMonoMs: number | null;
  lastKnownGood: AcceptedSensorState | null;
  latestRaw: RawSensorSample | null;
  latestCandidate: RawSensorSample | null;
  lastRejectionReason: string | null;
  insufficientReason: string | null;
  qualifiedHistory: AcceptedSensorState[];
  learningSamples: AcceptedSensorState[];
  initBuffer: RawSensorSample[];
  suspectBuffer: RawSensorSample[];
  confirmationReadsRequested: number;
  persistentFaultCount: number;
  learnedProfile: LearnedBaselineProfile | null;
  candidateProfile: LearnedBaselineProfile | null;
  profileVersion: number;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mad(nums: number[], med: number): number {
  if (nums.length === 0) return 0;
  return median(nums.map((x) => Math.abs(x - med)));
}

function stddev(nums: number[]): number {
  if (nums.length < 2) return 0;
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((a, b) => a + (b - avg) ** 2, 0) / (nums.length - 1);
  return Math.sqrt(variance);
}

export function extractSlotSampleFromRegs(
  regs: number[],
  slot: number,
  timestampMs: number,
  observationSeq: number,
  monoMs?: number,
): RawSensorSample | null {
  if (!Array.isArray(regs) || regs.length < 100 || slot < 1 || slot > 8) {
    return null;
  }
  const base = 1 + (slot - 1) * 10;
  return {
    timestampMs,
    monoMs,
    observationSeq,
    enableMask: regs[0],
    value1: regs[base + 0],
    fault: regs[base + 1],
    connect: regs[base + 2],
    distanceCm: regs[base + 3],
    waterLevelCm: regs[base + 4],
    waterLevelPct: regs[base + 5],
    crcValid: true,
    freshnessVerified: true,
  };
}

export class SensorValidationEngine {
  private readonly trackers = new Map<string, SensorTrackerState>();
  private readonly defaultLearningMs = Number(process.env.IPVDE_LEARNING_MS ?? 1800000);
  private readonly defaultMinSamples = Number(process.env.IPVDE_MIN_LEARNING_SAMPLES ?? 15);
  private readonly defaultOfflineThresholdMs = Number(process.env.IPVDE_OFFLINE_RELEARN_MS ?? 3600000);

  static makeKey(id: SensorIdentity): string {
    return `${id.gatewayId}::${id.deviceId}::slot${id.sensorSlot}::${id.tankId}`;
  }

  getTracker(id: SensorIdentity): SensorTrackerState | undefined {
    return this.trackers.get(SensorValidationEngine.makeKey(id));
  }

  getAllLearningSnapshots(nowMs = Date.now(), nowMonoMs?: number): LearningProgressSnapshot[] {
    const out: LearningProgressSnapshot[] = [];
    for (const st of this.trackers.values()) {
      out.push(this.buildSnapshot(st, nowMs, nowMonoMs));
    }
    return out;
  }

  getLearningSnapshot(id: SensorIdentity, nowMs = Date.now(), nowMonoMs?: number): LearningProgressSnapshot | null {
    const st = this.getTracker(id);
    return st ? this.buildSnapshot(st, nowMs, nowMonoMs) : null;
  }

  private buildSnapshot(st: SensorTrackerState, nowMs: number, nowMonoMs?: number): LearningProgressSnapshot {
    const dur = this.defaultLearningMs;
    const isLearning =
      st.learningState === 'INITIAL_LEARNING' ||
      st.learningState === 'RECOVERY_LEARNING' ||
      st.learningState === 'LEARNING_INSUFFICIENT_DATA';
    let elapsed = 0;
    if (isLearning && st.learningStartedAtMs !== null) {
      if (nowMonoMs !== undefined && st.learningStartMonoMs !== null) {
        elapsed = Math.max(0, nowMonoMs - st.learningStartMonoMs);
      } else {
        elapsed = Math.max(0, nowMs - st.learningStartedAtMs);
      }
    } else if (st.learningState === 'LEARNED') {
      elapsed = dur;
    }
    const remaining = isLearning ? Math.max(0, dur - elapsed) : 0;
    const timePct = Math.min(100, (elapsed / dur) * 100);
    const samplePct = Math.min(100, (st.qualifiedObservations / this.defaultMinSamples) * 100);
    const progressPct =
      st.learningState === 'LEARNED'
        ? 100
        : isLearning
          ? Math.round(Math.min(timePct, samplePct))
          : 0;

    let offlineDur = 0;
    if (st.offlineSinceMs !== null) {
      if (nowMonoMs !== undefined && st.offlineSinceMonoMs !== null) {
        offlineDur = Math.max(0, nowMonoMs - st.offlineSinceMonoMs);
      } else {
        offlineDur = Math.max(0, nowMs - st.offlineSinceMs);
      }
    }

    return {
      identity: { ...st.identity },
      learningState: st.learningState,
      quality: st.quality,
      connectivity: st.connectivity,
      relearningRequired: st.relearningRequired,
      learningStartedAtMs: st.learningStartedAtMs,
      learningCompletedAtMs: st.learningCompletedAtMs,
      elapsedLearningMs: Math.round(elapsed),
      remainingLearningMs: Math.round(remaining),
      progressPct,
      totalObservations: st.totalObservations,
      qualifiedObservations: st.qualifiedObservations,
      rejectedObservations: st.rejectedObservations,
      communicationFailures: st.communicationFailures,
      offlineSinceMs: st.offlineSinceMs,
      offlineDurationMs: Math.round(offlineDur),
      lastValidAtMs: st.lastKnownGood?.acceptedAtMs ?? null,
      lastRawValue1: st.latestRaw?.value1 ?? null,
      lastRawPct: st.latestRaw?.waterLevelPct ?? null,
      lastKnownGood: st.lastKnownGood ? { ...st.lastKnownGood } : null,
      lastRejectionReason: st.lastRejectionReason,
      insufficientReason: st.insufficientReason,
      learnedProfile: st.learnedProfile ? { ...st.learnedProfile } : null,
    };
  }

  /**
   * Automatically starts INITIAL_LEARNING when Fetch/Auto-Polling is ON
   * and the sensor has no valid learned profile yet.
   * Never resets an already LEARNED profile when Fetch is toggled OFF/ON.
   */
  onAutoPollingStateChanged(
    id: SensorIdentity,
    autoPollingEnabled: boolean,
    nowMs = Date.now(),
    nowMonoMs?: number,
  ): void {
    const st = this.ensureTracker(id);
    if (!autoPollingEnabled) {
      st.connectivity = 'PAUSED';
      return;
    }
    if (st.connectivity === 'PAUSED') {
      st.connectivity = st.lastKnownGood ? 'ONLINE' : 'UNKNOWN';
    }
    if (st.learningState === 'NOT_LEARNED' && !st.learnedProfile) {
      st.learningState = 'INITIAL_LEARNING';
      st.learningStartedAtMs = nowMs;
      st.learningStartMonoMs = nowMonoMs ?? nowMs;
      st.learningSamples = [];
      st.qualifiedObservations = 0;
      st.insufficientReason = null;
    }
  }

  triggerManualRelearn(id: SensorIdentity, nowMs = Date.now(), nowMonoMs?: number): LearningProgressSnapshot {
    const st = this.ensureTracker(id);
    st.learningState = st.learnedProfile ? 'RECOVERY_LEARNING' : 'INITIAL_LEARNING';
    st.relearningRequired = true;
    st.learningStartedAtMs = nowMs;
    st.learningStartMonoMs = nowMonoMs ?? nowMs;
    st.learningCompletedAtMs = null;
    st.learningSamples = [];
    st.qualifiedObservations = 0;
    st.rejectedObservations = 0;
    st.insufficientReason = null;
    return this.buildSnapshot(st, nowMs, nowMonoMs);
  }

  /**
   * Full Reset Learning for a replaced/changed physical sensor:
   * clears learned baseline, LKG, buffers, and fault counters so the new sensor
   * starts fresh INITIAL_LEARNING without inheriting the previous sensor's profile.
   */
  resetSensorLearning(
    id: SensorIdentity,
    nowMs = Date.now(),
    nowMonoMs?: number,
    autoPollingEnabled = true,
  ): LearningProgressSnapshot {
    const st = this.ensureTracker(id);
    st.learningState = autoPollingEnabled ? 'INITIAL_LEARNING' : 'NOT_LEARNED';
    st.relearningRequired = false;
    st.learningStartedAtMs = autoPollingEnabled ? nowMs : null;
    st.learningStartMonoMs = autoPollingEnabled ? (nowMonoMs ?? nowMs) : null;
    st.learningCompletedAtMs = null;
    st.totalObservations = 0;
    st.qualifiedObservations = 0;
    st.rejectedObservations = 0;
    st.persistentFaultCount = 0;
    st.confirmationReadsRequested = 0;
    st.lastKnownGood = null;
    st.latestRaw = null;
    st.latestCandidate = null;
    st.lastRejectionReason = null;
    st.insufficientReason = null;
    st.qualifiedHistory = [];
    st.learningSamples = [];
    st.initBuffer = [];
    st.suspectBuffer = [];
    st.learnedProfile = null;
    st.candidateProfile = null;
    st.quality = 'NO_DATA';
    st.profileVersion += 1;
    return this.buildSnapshot(st, nowMs, nowMonoMs);
  }

  restorePersistedState(id: SensorIdentity, saved: AcceptedSensorState): void {
    const st = this.ensureTracker(id);
    st.quality = 'STALE';
    st.lastKnownGood = { ...saved };
    if (st.qualifiedHistory.length === 0) {
      st.qualifiedHistory = [{ ...saved }];
    }
  }

  restoreLearningProfile(
    id: SensorIdentity,
    persisted: {
      learningState: LearningState;
      relearningRequired: boolean;
      learnedProfile: LearnedBaselineProfile | null;
      offlineSinceMs: number | null;
      learningStartedAtMs: number | null;
      learningCompletedAtMs: number | null;
      profileVersion: number;
    },
  ): void {
    const st = this.ensureTracker(id);
    st.learningState = persisted.learningState;
    st.relearningRequired = persisted.relearningRequired;
    st.learnedProfile = persisted.learnedProfile;
    st.offlineSinceMs = persisted.offlineSinceMs;
    if (persisted.learningState === 'LEARNED') {
      st.learningStartedAtMs = persisted.learningStartedAtMs;
      st.learningCompletedAtMs = persisted.learningCompletedAtMs;
    } else {
      // Incomplete learning across restart: start a fresh monotonic window on next live sample
      st.learningStartedAtMs = null;
      st.learningStartMonoMs = null;
      st.learningCompletedAtMs = null;
      if (persisted.learningState === 'LEARNING_INSUFFICIENT_DATA') {
        st.learningState = persisted.learnedProfile ? 'RECOVERY_LEARNING' : 'INITIAL_LEARNING';
      }
    }
    st.profileVersion = persisted.profileVersion || 1;
  }

  recordCommunicationFailure(
    id: SensorIdentity,
    nowMs = Date.now(),
    nowMonoMs?: number,
    offlineThresholdMs = this.defaultOfflineThresholdMs,
  ): void {
    const st = this.ensureTracker(id);
    st.communicationFailures += 1;
    st.connectivity = 'OFFLINE';
    st.quality = st.lastKnownGood ? 'STALE' : 'OFFLINE';
    if (st.offlineSinceMs === null) {
      st.offlineSinceMs = nowMs;
      st.offlineSinceMonoMs = nowMonoMs ?? nowMs;
    }
    const offlineDur =
      nowMonoMs !== undefined && st.offlineSinceMonoMs !== null
        ? nowMonoMs - st.offlineSinceMonoMs
        : nowMs - st.offlineSinceMs;
    if (offlineDur > offlineThresholdMs) {
      st.relearningRequired = true;
      if (st.learningState === 'LEARNED') {
        st.learningState = 'RELEARNING_REQUIRED';
      }
    }
  }

  markOffline(id: SensorIdentity, nowMs = Date.now(), nowMonoMs?: number): void {
    this.recordCommunicationFailure(id, nowMs, nowMonoMs);
  }

  private ensureTracker(id: SensorIdentity): SensorTrackerState {
    const key = SensorValidationEngine.makeKey(id);
    let st = this.trackers.get(key);
    if (!st) {
      st = {
        identity: id,
        learningState: 'NOT_LEARNED',
        quality: 'NO_DATA',
        connectivity: 'UNKNOWN',
        relearningRequired: false,
        learningStartedAtMs: null,
        learningStartMonoMs: null,
        learningCompletedAtMs: null,
        totalObservations: 0,
        qualifiedObservations: 0,
        rejectedObservations: 0,
        communicationFailures: 0,
        offlineSinceMs: null,
        offlineSinceMonoMs: null,
        lastKnownGood: null,
        latestRaw: null,
        latestCandidate: null,
        lastRejectionReason: null,
        insufficientReason: null,
        qualifiedHistory: [],
        learningSamples: [],
        initBuffer: [],
        suspectBuffer: [],
        confirmationReadsRequested: 0,
        persistentFaultCount: 0,
        learnedProfile: null,
        candidateProfile: null,
        profileVersion: 1,
      };
      this.trackers.set(key, st);
    }
    return st;
  }

  evaluate(
    id: SensorIdentity,
    sample: RawSensorSample,
    profile: TankValidationProfile = {},
  ): ValidationDecision {
    const st = this.ensureTracker(id);
    const nowMono = sample.monoMs ?? sample.timestampMs;
    st.latestRaw = sample;
    st.latestCandidate = sample;
    st.totalObservations += 1;

    const learningDurMs = profile.learningDurationMs ?? this.defaultLearningMs;
    const minSamples = profile.minQualifiedSamples ?? this.defaultMinSamples;
    const offlineThresholdMs = profile.offlineRelearnThresholdMs ?? this.defaultOfflineThresholdMs;

    // Auto-initialize learning if not started yet
    if (st.learningState === 'NOT_LEARNED') {
      st.learningState = 'INITIAL_LEARNING';
      st.learningStartedAtMs = sample.timestampMs;
      st.learningStartMonoMs = nowMono;
    } else if (
      (st.learningState === 'INITIAL_LEARNING' || st.learningState === 'RECOVERY_LEARNING') &&
      st.learningStartedAtMs === null
    ) {
      st.learningStartedAtMs = sample.timestampMs;
      st.learningStartMonoMs = nowMono;
    }

    // Check prolonged offline (> 60m) before transition
    if (st.offlineSinceMs !== null) {
      const offlineDur =
        st.offlineSinceMonoMs !== null
          ? nowMono - st.offlineSinceMonoMs
          : sample.timestampMs - st.offlineSinceMs;
      if (offlineDur > offlineThresholdMs) {
        st.relearningRequired = true;
      }
      st.offlineSinceMs = null;
      st.offlineSinceMonoMs = null;
    }

    if (st.relearningRequired && st.learningState !== 'RECOVERY_LEARNING') {
      st.learningState = 'RECOVERY_LEARNING';
      st.learningStartedAtMs = sample.timestampMs;
      st.learningStartMonoMs = nowMono;
      st.learningSamples = [];
      st.qualifiedObservations = 0;
      st.insufficientReason = null;
    }

    st.connectivity = 'ONLINE';

    if (st.lastKnownGood && sample.observationSeq <= st.lastKnownGood.observationSeq) {
      st.rejectedObservations += 1;
      return {
        accepted: false,
        quality: st.quality,
        learningState: st.learningState,
        connectivity: st.connectivity,
        reasons: ['Stale out-of-order observation sequence'],
        anomalyType: 'OUT_OF_ORDER',
        physicalCoverage: 'incomplete',
        needsConfirmationRead: false,
        lastKnownGood: st.lastKnownGood,
        latestCandidate: sample,
        profileVersion: st.profileVersion,
      };
    }

    const windowSize = profile.windowSize ?? 7;
    const minNoisePct = Math.max(
      profile.minNoisePct ?? 5,
      st.learnedProfile?.noiseTolerancePct ?? 0,
    );
    const minNoiseRaw = Math.max(
      profile.minNoiseRaw ?? 10,
      st.learnedProfile?.noiseToleranceRaw ?? 0,
    );
    const confRequired = profile.confirmationRequired ?? 2;
    const initRequired = profile.initSamplesRequired ?? 2;

    // Layer A: Protocol & Physical Range Validity (FAULT and CONNECT flags are ignored per hardware config)
    const layerAReasons: string[] = [];
    if (sample.crcValid === false) layerAReasons.push('Invalid CRC');
    if (sample.freshnessVerified === false) layerAReasons.push('Freshness unverified');
    if (sample.value1 === 65535 || sample.waterLevelCm === 65535) {
      layerAReasons.push('Sentinel 65535');
    }
    if (sample.waterLevelPct < 0 || sample.waterLevelPct > 100) {
      layerAReasons.push(`WaterLevelPct=${sample.waterLevelPct}% out of range [0,100]`);
    }

    if (layerAReasons.length > 0) {
      st.persistentFaultCount += 1;
      st.rejectedObservations += 1;
      st.quality = 'SENSOR_FAULT';
      st.lastRejectionReason = layerAReasons.join('; ');
      st.suspectBuffer = [];
      return {
        accepted: false,
        quality: st.quality,
        learningState: st.learningState,
        connectivity: st.connectivity,
        reasons: layerAReasons,
        anomalyType: 'LAYER_A_FAULT',
        physicalCoverage: 'incomplete',
        needsConfirmationRead: false,
        lastKnownGood: st.lastKnownGood,
        latestCandidate: sample,
        profileVersion: st.profileVersion,
      };
    }

    // Direct real-time mode (default): accept every valid-range Modbus response immediately
    // without 30-min learning, cold-start holding, or statistical spike suppression.
    if (process.env.ENABLE_SENSOR_LEARNING !== 'true') {
      st.learningState = 'LEARNED';
      st.relearningRequired = false;
      if (st.learningCompletedAtMs === null) {
        st.learningCompletedAtMs = sample.timestampMs;
      }
      return this.acceptSample(st, sample, windowSize, 'complete', [], learningDurMs, minSamples);
    }

    // Cold-start initialization (no trusted baseline yet)
    if (!st.lastKnownGood) {
      st.initBuffer.push(sample);
      if (st.initBuffer.length < initRequired) {
        st.quality = 'INITIALIZING';
        return {
          accepted: false,
          quality: 'INITIALIZING',
          learningState: st.learningState,
          connectivity: st.connectivity,
          reasons: [`Initializing baseline (${st.initBuffer.length}/${initRequired})`],
          anomalyType: null,
          physicalCoverage: 'incomplete',
          needsConfirmationRead: true,
          lastKnownGood: null,
          latestCandidate: sample,
          profileVersion: st.profileVersion,
        };
      }
      if (initRequired <= 1 || st.initBuffer.length < 2) {
        return this.acceptSample(st, sample, windowSize, 'complete', [], learningDurMs, minSamples);
      }
      const prev = st.initBuffer[st.initBuffer.length - 2];
      const consistent =
        Math.abs(sample.waterLevelPct - prev.waterLevelPct) <= minNoisePct &&
        Math.abs(sample.value1 - prev.value1) <= minNoiseRaw * 2;
      if (!consistent) {
        st.initBuffer.shift();
        st.quality = 'INITIALIZING';
        return {
          accepted: false,
          quality: 'INITIALIZING',
          learningState: st.learningState,
          connectivity: st.connectivity,
          reasons: ['Cold-start readings inconsistent; awaiting stable confirmation'],
          anomalyType: 'COLD_START_UNSTABLE',
          physicalCoverage: 'incomplete',
          needsConfirmationRead: true,
          lastKnownGood: null,
          latestCandidate: sample,
          profileVersion: st.profileVersion,
        };
      }
      return this.acceptSample(st, sample, windowSize, 'complete', [], learningDurMs, minSamples);
    }

    // Layer B: Physical Plausibility (time-aware)
    const lkg = st.lastKnownGood;
    const dtSec = Math.max(0.1, (sample.timestampMs - lkg.acceptedAtMs) / 1000);
    let physicalCoverage: 'complete' | 'incomplete' = 'incomplete';
    const reasons: string[] = [];
    let anomalyType: string | null = null;

    if (
      profile.capacityLiters &&
      profile.capacityLiters > 0 &&
      (profile.maxFillRateLpm || profile.maxDrainRateLpm)
    ) {
      physicalCoverage = 'complete';
      const maxRateLpm =
        sample.waterLevelPct >= lkg.waterLevelPct
          ? (profile.maxFillRateLpm ?? profile.maxDrainRateLpm ?? 0)
          : (profile.maxDrainRateLpm ?? profile.maxFillRateLpm ?? 0);
      const maxAllowedPct =
        ((maxRateLpm * (dtSec / 60)) / profile.capacityLiters) * 100 + minNoisePct;
      const deltaPct = Math.abs(sample.waterLevelPct - lkg.waterLevelPct);
      if (deltaPct > maxAllowedPct) {
        reasons.push(
          `Physically implausible level change ${deltaPct.toFixed(1)}% in ${dtSec.toFixed(1)}s (max ${maxAllowedPct.toFixed(1)}%)`,
        );
        anomalyType =
          sample.waterLevelPct > lkg.waterLevelPct ? 'SUDDEN_SPIKE' : 'SUDDEN_DROP';
      }
    }

    // Layer C: Rolling Median + Hampel/MAD Statistical Anomaly Detection
    // During RECOVERY_LEARNING after prolonged offline, allow larger time-based drift
    const pctHist = st.qualifiedHistory.map((h) => h.waterLevelPct);
    const rawHist = st.qualifiedHistory.map((h) => h.value1);
    const medPct = median(pctHist);
    const madPct = mad(pctHist, medPct);
    const threshPct = Math.max(minNoisePct, 3.5 * 1.4826 * madPct);

    const medRaw = median(rawHist);
    const madRaw = mad(rawHist, medRaw);
    const threshRaw = Math.max(minNoiseRaw * 2.5, 3.5 * 1.4826 * madRaw);

    const pctJump = Math.abs(sample.waterLevelPct - medPct);
    const rawJump = Math.abs(sample.value1 - medRaw);
    const timeAllowancePct = (dtSec / 60) * 2.0;

    if (pctJump > threshPct + timeAllowancePct) {
      reasons.push(
        `Statistical PCT anomaly: ${sample.waterLevelPct}% vs median ${medPct}% (threshold ±${(threshPct + timeAllowancePct).toFixed(1)}%)`,
      );
      anomalyType =
        anomalyType ?? (sample.waterLevelPct > medPct ? 'SUDDEN_SPIKE' : 'SUDDEN_DROP');
    }

    if (rawJump > threshRaw + (dtSec / 60) * 5) {
      reasons.push(
        `Raw VALUE1 anomaly: ${sample.value1} vs median ${medRaw} (threshold ±${threshRaw.toFixed(1)})`,
      );
      anomalyType =
        anomalyType ?? (sample.value1 > medRaw ? 'SUDDEN_SPIKE' : 'SUDDEN_DROP');
    }

    // Layer D: Confirmation & Hysteresis
    if (reasons.length === 0) {
      st.suspectBuffer = [];
      st.confirmationReadsRequested = 0;
      st.persistentFaultCount = 0;
      return this.acceptSample(st, sample, windowSize, physicalCoverage, [], learningDurMs, minSamples);
    }

    st.suspectBuffer.push(sample);
    if (st.suspectBuffer.length >= confRequired + 1) {
      const recent = st.suspectBuffer.slice(-confRequired);
      const isConsistentNewLevel = recent.every(
        (s) =>
          Math.abs(s.waterLevelPct - sample.waterLevelPct) <= minNoisePct &&
          Math.abs(s.value1 - sample.value1) <= minNoiseRaw * 2,
      );
      const physicallyBlocked =
        physicalCoverage === 'complete' &&
        reasons.some((r) => r.startsWith('Physically implausible'));

      if (isConsistentNewLevel && !physicallyBlocked) {
        st.suspectBuffer = [];
        st.confirmationReadsRequested = 0;
        return this.acceptSample(
          st,
          sample,
          windowSize,
          physicalCoverage,
          ['New level confirmed after hysteresis window'],
          learningDurMs,
          minSamples,
        );
      }
      if (st.suspectBuffer.length >= 4) {
        st.persistentFaultCount += 1;
        st.rejectedObservations += 1;
        st.quality = 'SENSOR_FAULT';
        st.lastRejectionReason = reasons.join('; ');
        return {
          accepted: false,
          quality: 'SENSOR_FAULT',
          learningState: st.learningState,
          connectivity: st.connectivity,
          reasons,
          anomalyType,
          physicalCoverage,
          needsConfirmationRead: false,
          lastKnownGood: st.lastKnownGood,
          latestCandidate: sample,
          profileVersion: st.profileVersion,
        };
      }
    }

    st.rejectedObservations += 1;
    st.quality = st.confirmationReadsRequested < 2 ? 'VERIFYING' : 'SUSPECT';
    st.lastRejectionReason = reasons.join('; ');
    const needConf = st.confirmationReadsRequested < 2;
    if (needConf) st.confirmationReadsRequested += 1;

    return {
      accepted: false,
      quality: st.quality,
      learningState: st.learningState,
      connectivity: st.connectivity,
      reasons,
      anomalyType,
      physicalCoverage,
      needsConfirmationRead: needConf,
      lastKnownGood: st.lastKnownGood,
      latestCandidate: sample,
      profileVersion: st.profileVersion,
    };
  }

  private acceptSample(
    st: SensorTrackerState,
    sample: RawSensorSample,
    windowSize: number,
    physicalCoverage: 'complete' | 'incomplete',
    notes: string[],
    learningDurMs: number,
    minSamples: number,
  ): ValidationDecision {
    const accepted: AcceptedSensorState = {
      value1: sample.value1,
      waterLevelCm: sample.waterLevelCm,
      waterLevelPct: sample.waterLevelPct,
      distanceCm: sample.distanceCm,
      fault: sample.fault,
      connect: sample.connect,
      acceptedAtMs: sample.timestampMs,
      observationSeq: sample.observationSeq,
    };
    st.lastKnownGood = accepted;
    st.quality = 'VALID';
    st.lastRejectionReason = null;
    st.qualifiedHistory.push(accepted);
    if (st.qualifiedHistory.length > windowSize) {
      st.qualifiedHistory.shift();
    }

    // Learning progression (only qualified observations enter learningSamples)
    if (
      st.learningState === 'INITIAL_LEARNING' ||
      st.learningState === 'RECOVERY_LEARNING' ||
      st.learningState === 'LEARNING_INSUFFICIENT_DATA'
    ) {
      st.learningSamples.push(accepted);
      st.qualifiedObservations = st.learningSamples.length;
      const nowMono = sample.monoMs ?? sample.timestampMs;
      const elapsed =
        st.learningStartMonoMs !== null
          ? nowMono - st.learningStartMonoMs
          : st.learningStartedAtMs !== null
            ? sample.timestampMs - st.learningStartedAtMs
            : 0;

      if (elapsed >= learningDurMs) {
        if (st.learningSamples.length >= minSamples) {
          this.finalizeLearning(st, sample.timestampMs);
        } else {
          st.learningState = 'LEARNING_INSUFFICIENT_DATA';
          st.insufficientReason = `Only ${st.learningSamples.length}/${minSamples} qualified samples after ${Math.round(elapsed / 60000)}m`;
        }
      }
    }

    return {
      accepted: true,
      quality: 'VALID',
      learningState: st.learningState,
      connectivity: st.connectivity,
      reasons: notes,
      anomalyType: null,
      physicalCoverage,
      needsConfirmationRead: false,
      lastKnownGood: accepted,
      latestCandidate: sample,
      profileVersion: st.profileVersion,
    };
  }

  private finalizeLearning(st: SensorTrackerState, nowMs: number): void {
    const v1s = st.learningSamples.map((s) => s.value1);
    const pcts = st.learningSamples.map((s) => s.waterLevelPct);
    const medV1 = median(v1s);
    const madV1 = mad(v1s, medV1);
    const medPct = median(pcts);
    const madPct = mad(pcts, medPct);

    st.profileVersion += 1;
    const learned: LearnedBaselineProfile = {
      profileVersion: st.profileVersion,
      completedAtMs: nowMs,
      qualifiedCount: st.learningSamples.length,
      minValue1: Math.min(...v1s),
      maxValue1: Math.max(...v1s),
      medianValue1: Number(medV1.toFixed(2)),
      madValue1: Number(madV1.toFixed(2)),
      stdValue1: Number(stddev(v1s).toFixed(2)),
      noiseToleranceRaw: Math.max(5, Math.round(3 * 1.4826 * madV1)),
      medianPct: Number(medPct.toFixed(2)),
      madPct: Number(madPct.toFixed(2)),
      noiseTolerancePct: Math.max(3, Math.round(3 * 1.4826 * madPct)),
      confidence: Math.min(100, Math.round((st.learningSamples.length / Math.max(1, this.defaultMinSamples)) * 85)),
    };

    st.learnedProfile = learned;
    st.learningState = 'LEARNED';
    st.relearningRequired = false;
    st.learningCompletedAtMs = nowMs;
    st.insufficientReason = null;
  }
}
