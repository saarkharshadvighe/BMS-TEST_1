import { randomBytes, randomUUID } from 'crypto';
import { hostname } from 'os';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { revalidateDbAuthorization } from '../common/helpers/write-authz.helper';
import mqtt, { MqttClient } from 'mqtt';
import { IHardwareCommunicationService } from './communication.interface';
import {
  EffectiveDeviceTiming,
  resolveEffectiveDeviceTiming,
} from './device-timing.helper';
import { BrokerSettings } from './entities/broker-settings.entity';
import { formatIstDateTime12h } from '../common/utils/ist-time';
import { Device } from '../devices/entities/device.entity';
import {
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
  computeRs485WireTimeMs,
  DecodedModbusResponse,
  decodeModbusRtuRequest,
  decodeModbusRtuResponse,
  extractModbusRtuFrames,
  fromModbusWireAddress,
  matchModbusResponse,
  toModbusWireAddress,
  validateModbusReadBounds,
  validateModbusSlaveId,
  validateModbusWriteBounds,
  WireAddressingMode,
} from './modbus-raw';
import {
  buildDeviceRuntimeState,
  DeviceRuntimeState,
  recordDeviceRttSample,
  resolveCanonicalBusKey,
  resolveCanonicalTopicId,
} from './device-runtime-state';
import {
  computeGatewayCapacity,
  computeNextDueTimeMs,
  nextBusWakeupDelayMs,
  selectNextDueDevice,
} from './bus-scheduler';
import {
  DeviceStateChangeEvent,
  DeviceStateSnapshot,
  DeviceStateStore,
} from './device-state.store';
import {
  MqttRateLimiter,
  MqttReconnectPolicy,
  PublishPurpose,
} from './mqtt-rate-limiter';
import { CommunicationLatencyMetrics } from './communication-latency-metrics';
import { canCoalescePendingRead } from './register-read-planner';
import { acquireSingleEngineLock, SingleEngineLockHandle } from './single-engine-lock';
import { WriteCommandRecord, WriteCommandService } from './write-command.service';
import { assertRegisterWriteSafety, validateRegisterWriteSafety } from '../common/helpers/register-safety.helper';

export const TRUSTED_INTERNAL_WRITE_REASONS = new Set([
  'stress_test',
  'mixed_workload',
  'phase_test_harness',
  'acceptance_test',
  'gate_a_test_fixture',
  'phase0_test',
  'phase1_test',
  'phase4_test',
  'phase5_test',
  'phase6_test',
] as const);
export type TrustedInternalWriteReason =
  | 'stress_test'
  | 'mixed_workload'
  | 'phase_test_harness'
  | 'acceptance_test'
  | 'gate_a_test_fixture'
  | 'phase0_test'
  | 'phase1_test'
  | 'phase4_test'
  | 'phase5_test'
  | 'phase6_test';

export type WriteAuthorizationContext = (
  | { authorizeBeforeDispatch: () => Promise<boolean> | boolean; internalSystemReason?: never }
  | { internalSystemReason: TrustedInternalWriteReason; authorizeBeforeDispatch?: never }
) & {
  userId?: string | null;
  username?: string | null;
  previousConfirmedValue?: number | null;
  expectedStateRevision?: number | null;
  idempotencyKey?: string | null;
  queueTimeoutMs?: number;
  overallTimeoutMs?: number;
  writeAckTimeoutMs?: number;
  verifyTimeoutMs?: number;
  customAccess?: 'ro' | 'rw';
};

export type HardwareWriteStatus =
  | 'verified'
  | 'mismatch'
  | 'unverified_timeout'
  | 'observed_after_ack_timeout'
  | 'mismatch_after_ack_timeout'
  | 'unknown'
  | 'rejected'
  | 'cancelled'
  | 'transport_error';

export interface HardwareWriteResult {
  status: HardwareWriteStatus;
  value: number;
  requestedValue: number;
  observedValue: number | null;
  acknowledged: boolean;
  verified: boolean;
  executionUncertain: boolean;
  failureReason: string | null;
  persistenceStatus: 'clean' | 'pending' | 'persisted' | 'error';
  deviceId: string;
  registerAddress: number;
  transactionId: string;
  commandId?: string;
  commandState?: string;
  commandRecord?: WriteCommandRecord | null;
}

export interface ModbusPacketLog {
  id: number;
  ts: string;
  direction: 'OUT' | 'IN';
  kind: 'REQ' | 'RES' | 'FOREIGN_REQ' | 'RAW' | 'ERR';
  topicDeviceId: string;
  topic: string;
  hex: string;
  textPreview?: string;
  decodedSummary: string;
  rttMs?: number;
}

type TxState =
  | 'queued'
  | 'publishing'
  | 'awaiting_response'
  | 'waiting_for_late_response'
  | 'completed'
  | 'failed'
  | 'timed_out'
  | 'aborted'
  | 'uncertain';

interface CoalescedReadWaiter {
  startAddr: number;
  qty: number;
  resolve: (regs: number[]) => void;
  reject: (err: Error) => void;
}

interface PendingTx {
  requestId: string;
  txSeq: number;
  deviceId: string;
  topicDeviceId: string;
  physicalBusKey: string;
  configGeneration: number;
  connectionEpoch: number;
  fc: 3 | 6;
  slaveId: number;
  startAddr: number;
  qtyOrVal: number;
  expectedDataByteCount?: number;
  expectedFrameLength: number;
  wireAddress?: number;
  expectedWriteValue?: number;
  createdAtMs: number;
  sentAtMs: number;
  sentMonoMs: number;
  deadlineMs: number;
  deadlineMonoMs: number;
  softDeadlineMonoMs?: number;
  hardDeadlineMonoMs?: number;
  effectiveTiming?: EffectiveDeviceTiming;
  inGrace?: boolean;
  graceTimer?: NodeJS.Timeout | null;
  reserveVerification?: {
    requestId: string;
    deviceId: string;
    durationMs: number;
  };
  state: TxState;
  completionReason?: string;
  timer: NodeJS.Timeout | null;
  settled: boolean;
  coalescedWaiters?: CoalescedReadWaiter[];
  resolve: (res: { registers?: number[]; writeValue?: number }) => void;
  reject: (err: Error) => void;
}

interface QueuedWriteTask {
  requestId: string;
  deviceId: string;
  connectionEpoch: number;
  run: () => Promise<void>;
  cancel: (reason: string) => void;
}

interface QueuedReadTask {
  requestId: string;
  deviceId: string;
  slaveId: number;
  startAddr: number;
  qty: number;
  configGeneration: number;
  connectionEpoch: number;
  lastWriteSeq: number;
  deadlineMs: number;
  deadlineMonoMs: number;
  deadlineTimer: NodeJS.Timeout | null;
  waiters: Array<{
    startAddr: number;
    qty: number;
    resolve: (regs: number[]) => void;
    reject: (err: Error) => void;
  }>;
  run: () => Promise<void>;
  cancel: (reason: string) => void;
}

interface TimeoutSignature {
  slaveId: number;
  fc: 3 | 6;
  qtyOrVal: number;
  expiresAtMs: number;
  expiresMonoMs: number;
}

interface ExpiredTxEntry {
  opId: string;
  deviceId: string;
  slaveId: number;
  fc: 3 | 6;
  startAddr: number;
  qtyOrVal: number;
  configGeneration: number;
  expiredAtMonoMs: number;
  expiresAtMs: number;
  expiresMonoMs: number;
}

interface DeviceBusState {
  physicalBusKey: string;
  topicDeviceId: string;
  inFlight: PendingTx | null;
  writePreparing: boolean;
  writeQueue: QueuedWriteTask[];
  readQueue: QueuedReadTask[];
  consecutiveWrites: number;
  dispatchScheduled: boolean;
  dispatchTimer: NodeJS.Timeout | null;
  guardUntilMs: number;
  guardUntilMonoMs: number;
  verificationReservation: {
    requestId: string;
    deviceId: string;
    expiresMonoMs: number;
  } | null;
  lastTimeoutSignature: TimeoutSignature | null;
  recentSlaveTimeouts: Map<string, { startAddr: number; expiresAtMs: number; expiresMonoMs: number }>;
  consecutiveTimeouts: number;
  backoffMultiplier: number;
  pollTimer: NodeJS.Timeout | null;
  lastPolledDeviceId: string | null;
  lastSeenMs: number;
}

interface RangePollState {
  active: boolean;
  stoppedByUser: boolean;
  deviceId: string;
  configGeneration: number;
  startAddress: number;
  count: number;
  intervalMs: number;
  chunkSize: number;
  totalChunks: number;
  currentChunkIndex: number;
  timer: NodeJS.Timeout | null;
  lastRunAt: string | null;
  lastError: string | null;
}

@Injectable()
export class CommunicationService
  implements IHardwareCommunicationService, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommunicationService.name);
  readonly protocol = 'MQTT' as const;
  private simulationMode = false;
  private client: MqttClient | null = null;
  private mqttConnected = false;
  private mqttError: string | null = null;
  private wireMode: WireAddressingMode = 'zero-based';
  private reconnectWatchdogTimer: NodeJS.Timeout | null = null;

  // Per-physical-bus half-duplex RS485 bus state (keyed by canonical physicalBusKey)
  private readonly busByDevice = new Map<string, DeviceBusState>();
  // Fast lookup from MQTT topicDeviceId -> physicalBusKey
  private readonly busKeyByTopicId = new Map<string, string>();
  // Per-device runtime state (keyed by database deviceId)
  private readonly deviceStates = new Map<string, DeviceRuntimeState>();
  // Authoritative per-device register state & serialized SQLite persistence
  readonly stateStore = new DeviceStateStore();
  readonly writeCommands: WriteCommandService;
  // Reference-counted gateway MQTT subscriptions: topic -> subscriber device count
  private readonly gatewaySubRefCount = new Map<string, number>();
  // Explicit MQTT SUBACK readiness lifecycle per gateway response topic
  private readonly gatewaySubState = new Map<
    string,
    {
      state: 'UNSUBSCRIBED' | 'SUBSCRIBING' | 'READY' | 'FAILED' | 'UNSUBSCRIBING';
      epoch: number;
      retries: number;
      retryTimer: NodeJS.Timeout | null;
    }
  >();
  // Per-device custom range-poll loops (splits >100 registers into 100-reg chunks)
  private readonly rangePollByDevice = new Map<string, RangePollState>();
  // Bounded echo suppression (max 500 entries, 30s TTL)
  private readonly recentSentReqKeys = new Map<string, number>();
  // Bounded diagnostic log buffer (max 300 entries)
  private readonly modbusLogs: ModbusPacketLog[] = [];
  private readonly unsolicitedResponses: Array<{
    id: number;
    ts: string;
    topicDeviceId: string;
    topic: string;
    slaveId: number;
    fc: number;
    byteCount: number;
    registersCount: number;
    hex: string;
    reason: string;
  }> = [];
  private logSeq = 0;

  // Centralized rate limiter & controlled reconnect policy
  readonly rateLimiter = new MqttRateLimiter();
  readonly reconnectPolicy = new MqttReconnectPolicy();
  readonly latencyMetrics = new CommunicationLatencyMetrics();
  private txSeqCounter = 0;
  private readonly lastWriteAtByDevice = new Map<string, number>();
  private readonly lastWriteSeqByDevice = new Map<string, number>();
  private readonly maxCoalescedWaiters = 16;
  private readonly instanceClientId = `SAARK_PLATFORM_${hostname().replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'HOST'}_${process.pid}_${randomBytes(2).toString('hex')}`;
  private static activeEngine: CommunicationService | null = null;

  private readonly isTestEnv = process.env.NODE_ENV === 'test';
  private readonly pollTimeoutMs = Number(
    process.env.POLL_TIMEOUT_MS || (this.isTestEnv ? 6000 : 10000),
  );
  private readonly writeTimeoutMs = Number(
    process.env.WRITE_TIMEOUT_MS || (this.isTestEnv ? 5000 : 8000),
  );
  private readonly writeQueueCap = Number(process.env.WRITE_QUEUE_CAP || 16);
  private readonly readQueueCap = Number(process.env.READ_QUEUE_CAP || 32);
  private readonly maxWriteBurst = Number(process.env.MAX_WRITE_BURST || 4);
  private readonly maxGlobalInFlight = Number(process.env.MAX_GLOBAL_INFLIGHT || 50);
  private readonly initialJitterMaxMs = Number(process.env.POLL_JITTER_MAX_MS ?? 5000);
  private readonly postTimeoutGuardMs = Number(
    process.env.POST_TIMEOUT_GUARD_MS ?? (this.isTestEnv ? 500 : 1500),
  );
  private loraTurnaroundMs = Number(
    process.env.LORA_TURNAROUND_MS ?? (this.isTestEnv ? 0 : 250),
  );
  private readonly lateResponseWindowMs = Number(
    process.env.LATE_RESPONSE_WINDOW_MS ?? (this.isTestEnv ? 5000 : 8000),
  );
  private readonly lateResponseGraceMs = Number(
    process.env.LATE_RESPONSE_GRACE_MS ?? (this.isTestEnv ? 0 : 2000),
  );
  private readonly expiredTxLedgerByBus = new Map<string, ExpiredTxEntry[]>();
  private readonly maxExpiredLedgerPerBus = 200;
  private readonly maxDiagTtlMs = Number(process.env.MQTT_DIAGNOSTIC_TTL_MS || 600000);
  private globalInFlight = 0;
  private maxObservedGlobalInFlight = 0;
  private shuttingDown = false;
  private explicitDisconnect = false;
  private connectionEpoch = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private singleEngineLock: SingleEngineLockHandle | null = null;
  private customClientFactory: ((url: string, opts: mqtt.IClientOptions) => MqttClient) | undefined;
  private diagSession: { active: boolean; topicFilter: string; expiresAtMs: number; timer: NodeJS.Timeout | null } | null = null;
  private lastForeignWarnMs = 0;
  private lastConfiguredBrokerHost = '';

  // Metrics counters
  private metrics = {
    reqOut: 0,
    resIn: 0,
    pollsOk: 0,
    pollsTimeout: 0,
    pollsSkippedInflight: 0,
    unmatchedRes: 0,
    lateRes: 0,
    invalidRes: 0,
    exceptions: 0,
    foreignReq: 0,
    ignoredUnowned: 0,
    publishErrors: 0,
    subscriptionErrors: 0,
    subackFailures: 0,
    subscriptionRetries: 0,
    staleMappingCleanups: 0,
    invalidRequestRejections: 0,
    ambiguousOutcomes: 0,
    rejectedObsoleteRequests: 0,
    rateLimited: 0,
    reconnects: 0,
    extractedFrames: 0,
    concatenatedPayloads: 0,
    crcFailures: 0,
    truncatedFrames: 0,
    invalidByteCounts: 0,
    unsupportedFunctions: 0,
    unexpectedFunctionFrames: 0,
    unexpectedSlaveFrames: 0,
    duplicateResponses: 0,
    softTimeouts: 0,
    hardTimeouts: 0,
    acceptedLateResponses: 0,
    ambiguousLateResponses: 0,
    busRecoveryEvents: 0,
    writesOk: 0,
    writesAcked: 0,
    writesMismatch: 0,
    writesUnverifiedTimeout: 0,
    writesObservedAfterAckTimeout: 0,
    writesUncertain: 0,
    writesCancelled: 0,
    writesRejected: 0,
    diagRejected: 0,
    lastRttMs: 0,
    lastConnectedAtMs: 0,
  };

  constructor(
    @InjectRepository(BrokerSettings)
    private readonly brokerRepo: Repository<BrokerSettings>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    writeCommands?: WriteCommandService,
  ) {
    this.writeCommands = writeCommands ?? new WriteCommandService();
    this.stateStore.setPersister(async (deviceId, patch, guard) => {
      if (typeof this.deviceRepo.createQueryBuilder === 'function') {
        const setPayload: Record<string, any> = { ...patch };
        if (guard?.flushObserved) {
          setPayload.persistenceRevision = guard.nextStateRevision;
        }
        const qb = this.deviceRepo
          .createQueryBuilder()
          .update(Device)
          .set(setPayload)
          .where('id = :id', { id: deviceId })
          .andWhere('deleted_at IS NULL');
        if (guard) {
          qb.andWhere('config_generation = :gen', { gen: guard.expectedConfigGeneration });
          if (guard.flushObserved) {
            qb.andWhere('persistence_revision < :nextRev', { nextRev: guard.nextStateRevision });
          }
        }
        const res = await qb.execute();
        return (res.affected ?? 0) > 0;
      }
      if (guard && typeof this.deviceRepo.findOne === 'function') {
        const cur = await this.deviceRepo.findOne({ where: { id: deviceId } });
        if (!cur || cur.deletedAt) return false;
        const dbGen = Number((cur as any).configGeneration ?? 1);
        if (dbGen !== guard.expectedConfigGeneration) return false;
        if (guard.flushObserved && Number((cur as any).persistenceRevision ?? 0) >= guard.nextStateRevision) {
          return false;
        }
      }
      await this.deviceRepo.update(deviceId, {
        ...patch,
        ...(guard?.flushObserved ? { persistenceRevision: guard.nextStateRevision } : {}),
      } as any);
      return true;
    });
  }

  private isTestIsolationMode(): boolean {
    return (
      process.env.NODE_ENV === 'test' ||
      process.env.MQTT_TEST_ISOLATED === 'true' ||
      Boolean(process.env.JEST_WORKER_ID)
    );
  }

  private assertTestBrokerSafe(host: string) {
    if (!this.isTestIsolationMode()) return;
    const normalized = (host || '').trim().toLowerCase();
    const allowedLocal = ['localhost', '127.0.0.1', '::1', 'emqx', 'mock'];
    if (!allowedLocal.includes(normalized) || normalized.includes('saark.in')) {
      throw new BadRequestException(
        `Blocked production/external MQTT broker "${host}" in test isolation mode`,
      );
    }
  }

  async onModuleInit() {
    if (this.isSimulationBlocked()) {
      this.simulationMode = false;
    }
    await this.writeCommands.hydrateFromDatabase();
    if (!this.isTestIsolationMode() || process.env.SINGLE_ENGINE_LOCK_PATH) {
      this.singleEngineLock = acquireSingleEngineLock();
    }
    if (this.isTestIsolationMode()) {
      return;
    }
    const settings = await this.getBrokerSettings().catch(() => null);
    const hasEnabledAutoPollDevice =
      (await this.deviceRepo
        .count({
          where: { deletedAt: IsNull(), isEnabled: true, autoPolling: true },
        })
        .catch(() => 0)) > 0;
    const shouldAutoConnect =
      process.env.MQTT_AUTO_CONNECT === 'true' ||
      settings?.autoConnectEnabled === true ||
      (settings?.autoConnectEnabled == null && hasEnabledAutoPollDevice);
    if (shouldAutoConnect) {
      await this.connect().catch((e) => {
        this.logger.warn(`Auto-connect skipped/failed: ${e.message}`);
        this.scheduleReconnect();
      });
    }
    this.ensureReconnectWatchdog();
  }

  private ensureReconnectWatchdog() {
    if (this.isTestIsolationMode() || this.reconnectWatchdogTimer) return;
    this.reconnectWatchdogTimer = setInterval(() => {
      if (this.shuttingDown || this.explicitDisconnect) return;
      if (!this.mqttConnected && !this.reconnectTimer && !this.client?.connected) {
        this.logger.warn('MQTT client disconnected unexpectedly; triggering auto-reconnect');
        this.scheduleReconnect();
      }
    }, 15000);
    this.reconnectWatchdogTimer.unref?.();
  }

  async onModuleDestroy() {
    this.shuttingDown = true;
    if (this.reconnectWatchdogTimer) {
      clearInterval(this.reconnectWatchdogTimer);
      this.reconnectWatchdogTimer = null;
    }
    this.stopDiagnosticSession();
    // Preserve persisted autoConnectEnabled across server restarts; only manual disconnect() clears it.
    this.disconnectInternal(true);
    this.stateStore.clearTimers();
    this.singleEngineLock?.release();
    this.singleEngineLock = null;
    if (CommunicationService.activeEngine === this) {
      CommunicationService.activeEngine = null;
    }
    await this.stateStore.flushAllDirtyOnShutdown(1500);
  }

  isHardwareConnected(): boolean {
    return this.mqttConnected;
  }

  async getConnectionStatus(): Promise<'Connected' | 'Not Connected'> {
    return this.mqttConnected ? 'Connected' : 'Not Connected';
  }

  isSimulationBlocked(): boolean {
    const env = (process.env.NODE_ENV || '').trim().toLowerCase();
    if (!env || env === 'production' || (env !== 'test' && env !== 'development')) {
      return true;
    }
    if (process.env.SAARK_PRODUCTION === 'true') {
      return true;
    }
    if (env !== 'test' && process.env.MQTT_TEST_ISOLATED !== 'true') {
      return true;
    }
    const allowedLocal = new Set(['', 'localhost', '127.0.0.1', '::1', 'emqx', 'mock']);
    const mqttHost = (process.env.MQTT_HOST || '').trim().toLowerCase();
    const runtimeHost = (this.lastConfiguredBrokerHost || '').trim().toLowerCase();
    if (
      !allowedLocal.has(mqttHost) ||
      mqttHost.includes('saark.in') ||
      !allowedLocal.has(runtimeHost) ||
      runtimeHost.includes('saark.in')
    ) {
      return true;
    }
    const dbPath = (process.env.SQLITE_DB_PATH || '').trim().toLowerCase();
    if (
      (env !== 'test' && !dbPath) ||
      dbPath.endsWith('saark_bms.sqlite') ||
      dbPath.includes('saark_bms.sqlite')
    ) {
      return true;
    }
    return false;
  }

  getStatusSummary() {
    const effectiveSim = this.isSimulationBlocked() ? false : this.simulationMode;
    const brokerState =
      this.mqttError && !this.mqttConnected
        ? 'ERROR'
        : this.mqttConnected
          ? 'CONNECTED'
          : this.reconnectTimer
            ? 'RECONNECTING'
            : this.client
              ? 'CONNECTING'
              : 'DISCONNECTED';
    const masterStates = Array.from(this.busByDevice.values()).map((bus) => ({
      topicDeviceId: bus.topicDeviceId,
      masterState:
        bus.lastSeenMs === 0 && bus.consecutiveTimeouts === 0
          ? 'UNVERIFIED'
          : bus.consecutiveTimeouts >= 3
            ? 'OFFLINE'
            : bus.consecutiveTimeouts > 0
              ? 'DEGRADED'
              : 'ONLINE',
      lastValidResponseAtMs: bus.lastSeenMs > 0 ? bus.lastSeenMs : null,
      consecutiveTimeouts: bus.consecutiveTimeouts,
      writeQueueDepth: bus.writeQueue.length,
      readQueueDepth: bus.readQueue.length,
      capacity: computeGatewayCapacity(this.getBusDevices(bus.physicalBusKey)),
    }));
    const devList = Array.from(this.deviceStates.values());
    const rtts = devList.map((d) => d.averageRttMs).filter((x): x is number => typeof x === 'number');
    const avgRttMs = rtts.length > 0 ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : 0;
    const deviceOverview = {
      totalDevices: devList.length,
      onlineDevices: devList.filter((d) => d.availability === 'online').length,
      slowDevices: devList.filter((d) => d.availability === 'slow').length,
      degradedDevices: devList.filter((d) => d.availability === 'degraded').length,
      offlineDevices: devList.filter((d) => d.availability === 'offline').length,
      recoveringDevices: devList.filter((d) => d.availability === 'recovering').length,
      unknownDevices: devList.filter((d) => d.availability === 'initializing' || d.availability === 'stale').length,
      disabledDevices: devList.filter((d) => d.availability === 'disabled').length,
      activeMasters: this.busByDevice.size,
      uncertainBuses: Array.from(this.busByDevice.values()).filter((b) => b.guardUntilMonoMs > performance.now()).length,
      averageRttMs: avgRttMs,
      pendingRequests: this.globalInFlight + Array.from(this.busByDevice.values()).reduce((s, b) => s + b.readQueue.length + b.writeQueue.length, 0),
      persistenceFailures: this.stateStore.getMetricsSummary().persistenceFailures ?? 0,
    };
    return {
      hardwareConnected: this.mqttConnected,
      brokerState,
      masterStates,
      deviceOverview,
      simulationMode: effectiveSim,
      statusLabel: this.mqttConnected ? 'Connected' : 'Not Connected',
      mqttError: this.mqttError,
      metrics: {
        ...this.metrics,
        globalInFlight: this.globalInFlight,
        maxObservedGlobalInFlight: this.maxObservedGlobalInFlight,
        activeBuses: this.busByDevice.size,
        trackedDevices: this.deviceStates.size,
        ...this.stateStore.getMetricsSummary(),
        rateLimiter: this.rateLimiter.getSnapshot(),
        latency: this.latencyMetrics.getSummary(),
        diagSessionActive: Boolean(this.diagSession?.active),
        activeSubscriptions: this.gatewaySubRefCount.size,
        readySubscriptions: Array.from(this.gatewaySubState.values()).filter(
          (s) => s.state === 'READY' && s.epoch === this.connectionEpoch,
        ).length,
        pendingSubscriptions: Array.from(this.gatewaySubState.values()).filter(
          (s) => s.state === 'SUBSCRIBING' && s.epoch === this.connectionEpoch,
        ).length,
      },
      supportedFutureProtocols: ['MQTT', 'Modbus RTU/TCP', 'LoRaWAN'],
    };
  }

  setSimulationMode(enabled: boolean) {
    if (this.isSimulationBlocked()) {
      this.simulationMode = false;
      throw new ForbiddenException('Simulation mode is disabled in production or unisolated environments');
    }
    this.simulationMode = enabled;
    return this.getStatusSummary();
  }

  getWriteCommand(commandId: string) {
    return this.writeCommands.getCommand(commandId);
  }

  getDeviceWriteCommands(deviceId: string, limit = 25) {
    return this.writeCommands.getDeviceCommands(deviceId, limit);
  }

  getWriteCommandLatencySummary() {
    return this.writeCommands.getLatencySummary();
  }

  onCommandChange(cb: (rec: WriteCommandRecord) => void): () => void {
    return this.writeCommands.onCommandChange(cb);
  }

  private resolveTopicDeviceId(dev: Device): string {
    return resolveCanonicalTopicId(dev.topicDeviceId, dev.macAddress, dev.id);
  }

  private resolvePhysicalBusKey(dev: Device): string {
    return resolveCanonicalBusKey(dev.topicDeviceId, dev.macAddress, dev.id);
  }

  private getOrCreateBus(physicalBusKey: string, topicDeviceId?: string): DeviceBusState {
    let st = this.busByDevice.get(physicalBusKey);
    if (!st) {
      const tid = topicDeviceId || physicalBusKey;
      st = {
        physicalBusKey,
        topicDeviceId: tid,
        inFlight: null,
        writePreparing: false,
        writeQueue: [],
        readQueue: [],
        consecutiveWrites: 0,
        dispatchScheduled: false,
        dispatchTimer: null,
        guardUntilMs: 0,
        guardUntilMonoMs: 0,
        verificationReservation: null,
        lastTimeoutSignature: null,
        recentSlaveTimeouts: new Map<string, { startAddr: number; expiresAtMs: number; expiresMonoMs: number }>(),
        consecutiveTimeouts: 0,
        backoffMultiplier: 1,
        pollTimer: null,
        lastPolledDeviceId: null,
        lastSeenMs: 0,
      };
      this.busByDevice.set(physicalBusKey, st);
    }
    if (topicDeviceId) {
      st.topicDeviceId = topicDeviceId;
      this.busKeyByTopicId.set(topicDeviceId, physicalBusKey);
    }
    return st;
  }

  isGatewaySubscriptionReady(topicDeviceId: string): boolean {
    const resTopic = `${topicDeviceId}/MODBUS/RES/#`;
    const entry = this.gatewaySubState.get(resTopic);
    return Boolean(entry && entry.state === 'READY' && entry.epoch === this.connectionEpoch);
  }

  private subscribeTopic(topic: string, topicDeviceId?: string) {
    if (!this.client?.connected) return;
    const subEpoch = this.connectionEpoch;
    const existing = this.gatewaySubState.get(topic);
    if (existing?.retryTimer) {
      clearTimeout(existing.retryTimer);
      existing.retryTimer = null;
    }
    const prevRetries = existing?.epoch === subEpoch ? existing.retries : 0;
    let subackSettled = false;
    const subackTimeoutMs = Math.max(50, Number(process.env.MQTT_SUBACK_TIMEOUT_MS || 5000));
    const handleSubFailure = (reason: string) => {
      if (subEpoch !== this.connectionEpoch || !this.mqttConnected) return;
      if ((this.gatewaySubRefCount.get(topic) ?? 0) <= 0) {
        this.gatewaySubState.delete(topic);
        return;
      }
      this.metrics.subscriptionErrors += 1;
      this.metrics.subackFailures += 1;
      const nextRetries = prevRetries + 1;
      const delayMs = Math.min(10000, 200 * Math.pow(2, Math.min(6, prevRetries)));
      this.logger.warn(`MQTT subscribe failed for ${topic}: ${reason} (retry in ${delayMs}ms)`);
      const retryTimer = setTimeout(() => {
        const cur = this.gatewaySubState.get(topic);
        if (cur) cur.retryTimer = null;
        if (subEpoch === this.connectionEpoch && this.mqttConnected && (this.gatewaySubRefCount.get(topic) ?? 0) > 0) {
          this.metrics.subscriptionRetries += 1;
          this.subscribeTopic(topic, topicDeviceId);
        }
      }, delayMs);
      retryTimer.unref?.();
      this.gatewaySubState.set(topic, {
        state: 'FAILED',
        epoch: subEpoch,
        retries: nextRetries,
        retryTimer,
      });
    };

    const subackTimeoutTimer = setTimeout(() => {
      if (subackSettled) return;
      subackSettled = true;
      handleSubFailure(`SUBACK timeout after ${subackTimeoutMs}ms`);
    }, subackTimeoutMs);
    subackTimeoutTimer.unref?.();

    this.gatewaySubState.set(topic, {
      state: 'SUBSCRIBING',
      epoch: subEpoch,
      retries: prevRetries,
      retryTimer: subackTimeoutTimer,
    });
    this.client.subscribe(topic, { qos: 0 }, (err, granted) => {
      if (subackSettled) return;
      subackSettled = true;
      clearTimeout(subackTimeoutTimer);
      // Ignore late SUBACK from an obsolete connection epoch or disconnected client
      if (subEpoch !== this.connectionEpoch || !this.mqttConnected) {
        return;
      }
      const refCount = this.gatewaySubRefCount.get(topic) ?? 0;
      if (refCount <= 0) {
        this.gatewaySubState.delete(topic);
        return;
      }
      const subackFailed = Boolean(err) || (Array.isArray(granted) && granted.some((g) => g.qos === 128));
      if (subackFailed) {
        handleSubFailure(err?.message || 'SUBACK 0x80');
        return;
      }
      this.gatewaySubState.set(topic, {
        state: 'READY',
        epoch: subEpoch,
        retries: 0,
        retryTimer: null,
      });
      if (topicDeviceId) {
        const busKey = this.busKeyByTopicId.get(topicDeviceId);
        const bus = busKey ? this.busByDevice.get(busKey) : undefined;
        if (bus) {
          this.scheduleDispatch(bus);
          this.scheduleBusWakeup(bus, 0);
        }
      }
    });
  }

  private acquireGatewaySubscription(topicDeviceId: string) {
    for (const suffix of ['RES/#', 'REQ/#']) {
      const topic = `${topicDeviceId}/MODBUS/${suffix}`;
      const prev = this.gatewaySubRefCount.get(topic) ?? 0;
      this.gatewaySubRefCount.set(topic, prev + 1);
      const curState = this.gatewaySubState.get(topic);
      const needsSub =
        prev === 0 ||
        !curState ||
        curState.epoch !== this.connectionEpoch ||
        curState.state === 'FAILED' ||
        curState.state === 'UNSUBSCRIBED';
      if (needsSub && this.client?.connected) {
        this.subscribeTopic(topic, topicDeviceId);
      }
    }
  }

  private releaseGatewaySubscription(topicDeviceId: string) {
    for (const suffix of ['RES/#', 'REQ/#']) {
      const topic = `${topicDeviceId}/MODBUS/${suffix}`;
      const prev = this.gatewaySubRefCount.get(topic) ?? 0;
      if (prev <= 1) {
        this.gatewaySubRefCount.delete(topic);
        const st = this.gatewaySubState.get(topic);
        if (st?.retryTimer) {
          clearTimeout(st.retryTimer);
        }
        if (st) {
          st.state = 'UNSUBSCRIBING';
          st.retryTimer = null;
        }
        this.gatewaySubState.delete(topic);
        if (this.client?.connected) {
          this.client.unsubscribe(topic);
        }
      } else {
        this.gatewaySubRefCount.set(topic, prev - 1);
      }
    }
  }

  /**
   * Centralized application-side MQTT publish gateway.
   * All hardware and diagnostic publishes must pass through here.
   */
  private publishControlled(
    purpose: PublishPurpose,
    topic: string,
    payload: Buffer,
    opts: { qos: 0 | 1; retain?: boolean; expectedEpoch?: number },
    cb: (err?: Error | null) => void,
  ): boolean {
    if (this.shuttingDown || !this.mqttConnected || !this.client?.connected) {
      cb(new BadRequestException('MQTT broker is not connected'));
      return false;
    }
    if (opts.expectedEpoch !== undefined && opts.expectedEpoch !== this.connectionEpoch) {
      cb(new Error('Connection epoch expired before publish'));
      return false;
    }
    if (opts.retain && (topic.endsWith('/MODBUS/REQ') || topic.includes('/MODBUS/REQ/'))) {
      this.metrics.writesRejected += 1;
      cb(new BadRequestException('Retained MQTT messages are forbidden on hardware REQ topics'));
      return false;
    }
    if (!this.rateLimiter.tryAcquire(purpose)) {
      this.metrics.rateLimited += 1;
      cb(new BadRequestException(`MQTT publish rate limit reached (${purpose})`));
      return false;
    }
    this.metrics.reqOut += 1;
    this.client.publish(
      topic,
      payload,
      { qos: opts.qos, retain: Boolean(opts.retain) },
      (err) => {
        if (err) this.metrics.publishErrors += 1;
        cb(err);
      },
    );
    return true;
  }

  private takeToken(purpose: PublishPurpose = 'auto_poll'): boolean {
    return this.rateLimiter.tryAcquire(purpose);
  }

  getDeviceRuntimeStates(): DeviceRuntimeState[] {
    return Array.from(this.deviceStates.values());
  }

  getAuthoritativeSnapshot(dev: Device): DeviceStateSnapshot {
    const rt = this.deviceStates.get(dev.id);
    const gen = rt?.configGeneration ?? (Number((dev as any).configGeneration) || 1);
    this.stateStore.initializeDeviceState(dev, gen);
    return this.stateStore.getDeviceSnapshot(dev.id)!;
  }

  applyLocalRegisterPatch(dev: Device, patches: Record<number, number>) {
    const rt = this.deviceStates.get(dev.id);
    const gen = rt?.configGeneration ?? (Number((dev as any).configGeneration) || 1);
    this.stateStore.initializeDeviceState(dev, gen);
    return this.stateStore.applyLocalRegisterPatch(dev.id, patches);
  }

  async flushDeviceState(deviceId: string): Promise<boolean> {
    return this.stateStore.flushDeviceState(deviceId);
  }

  onStateChange(listener: (ev: DeviceStateChangeEvent) => void): () => void {
    return this.stateStore.onStateChange(listener);
  }

  private hasActiveVerificationReservation(
    bus: DeviceBusState,
    verificationRequestId?: string,
  ): boolean {
    const res = bus.verificationReservation;
    if (!res) return false;
    if (performance.now() > res.expiresMonoMs) {
      bus.verificationReservation = null;
      return false;
    }
    if (verificationRequestId && res.requestId === verificationRequestId) {
      return false;
    }
    return true;
  }

  private setBusInFlight(bus: DeviceBusState, tx: PendingTx) {
    if (bus.inFlight && bus.inFlight !== tx) {
      this.releaseInFlight(
        bus,
        bus.inFlight,
        'aborted',
        'Superseded in-flight transaction',
        undefined,
        new Error('Superseded in-flight transaction'),
      );
    }
    bus.inFlight = tx;
    this.globalInFlight += 1;
    if (this.globalInFlight > this.maxObservedGlobalInFlight) {
      this.maxObservedGlobalInFlight = this.globalInFlight;
    }
  }

  /**
   * Single completion funnel for every active transaction (RES, exception, timeout,
   * publish failure, disconnect, or shutdown). Ensures each transaction settles once
   * and schedules the next queued write or due poll without recursive stack growth.
   */
  private releaseInFlight(
    bus: DeviceBusState,
    tx: PendingTx,
    finalState: TxState,
    reason: string,
    result?: { registers?: number[]; writeValue?: number },
    err?: Error,
  ): boolean {
    if (bus.inFlight !== tx || tx.settled) {
      return false;
    }
    tx.settled = true;
    tx.state = finalState;
    tx.completionReason = reason;
    if (tx.timer) {
      clearTimeout(tx.timer);
      tx.timer = null;
    }
    if (tx.graceTimer) {
      clearTimeout(tx.graceTimer);
      tx.graceTimer = null;
    }
    bus.inFlight = null;
    this.globalInFlight = Math.max(0, this.globalInFlight - 1);

    if (finalState === 'timed_out') {
      this.stateStore.recordDeviceCommunicationFailure(tx.deviceId);
    }
    if (finalState === 'timed_out') {
      const nowWall = Date.now();
      const nowMono = performance.now();
      this.metrics.busRecoveryEvents += 1;
      bus.guardUntilMs = Math.max(bus.guardUntilMs, nowWall + this.postTimeoutGuardMs);
      bus.guardUntilMonoMs = Math.max(bus.guardUntilMonoMs, nowMono + this.postTimeoutGuardMs);
      bus.lastTimeoutSignature = {
        slaveId: tx.slaveId,
        fc: tx.fc,
        qtyOrVal: tx.qtyOrVal,
        expiresAtMs: nowWall + this.lateResponseWindowMs,
        expiresMonoMs: nowMono + this.lateResponseWindowMs,
      };
      const ledger = this.expiredTxLedgerByBus.get(bus.physicalBusKey) ?? [];
      ledger.push({
        opId: tx.requestId,
        deviceId: tx.deviceId,
        slaveId: tx.slaveId,
        fc: tx.fc,
        startAddr: tx.startAddr,
        qtyOrVal: tx.qtyOrVal,
        configGeneration: tx.configGeneration,
        expiredAtMonoMs: nowMono,
        expiresAtMs: nowWall + this.lateResponseWindowMs,
        expiresMonoMs: nowMono + this.lateResponseWindowMs,
      });
      if (ledger.length > this.maxExpiredLedgerPerBus) {
        ledger.splice(0, ledger.length - this.maxExpiredLedgerPerBus);
      }
      this.expiredTxLedgerByBus.set(bus.physicalBusKey, ledger);
      if (tx.fc === 3) {
        const quarantineMs = Math.max(this.postTimeoutGuardMs, this.pollTimeoutMs);
        bus.recentSlaveTimeouts.set(`${tx.slaveId}:${tx.fc}:${tx.qtyOrVal}`, {
          startAddr: tx.startAddr,
          expiresAtMs: nowWall + quarantineMs,
          expiresMonoMs: nowMono + quarantineMs,
        });
      }
    } else if (this.loraTurnaroundMs > 0) {
      const nowWall = Date.now();
      const nowMono = performance.now();
      bus.guardUntilMs = Math.max(bus.guardUntilMs, nowWall + this.loraTurnaroundMs);
      bus.guardUntilMonoMs = Math.max(bus.guardUntilMonoMs, nowMono + this.loraTurnaroundMs);
    }

    if (
      tx.fc === 6 &&
      tx.reserveVerification &&
      (finalState === 'completed' || finalState === 'timed_out') &&
      !this.shuttingDown &&
      this.mqttConnected
    ) {
      bus.verificationReservation = {
        requestId: tx.reserveVerification.requestId,
        deviceId: tx.reserveVerification.deviceId,
        expiresMonoMs: performance.now() + tx.reserveVerification.durationMs,
      };
    }

    if (err) {
      tx.reject(err);
      if (tx.coalescedWaiters) {
        for (const w of tx.coalescedWaiters) w.reject(err);
      }
    } else {
      tx.resolve(result ?? {});
      if (tx.coalescedWaiters && tx.fc === 3) {
        const allRegs = result?.registers ?? [];
        for (const w of tx.coalescedWaiters) {
          const offset = w.startAddr - tx.startAddr;
          w.resolve(allRegs.slice(offset, offset + w.qty));
        }
      }
    }

    if (this.getBusDevices(bus.physicalBusKey).length === 0 && !bus.inFlight && bus.writeQueue.length === 0) {
      if (bus.pollTimer) clearTimeout(bus.pollTimer);
      bus.pollTimer = null;
      if (bus.dispatchTimer) clearTimeout(bus.dispatchTimer);
      bus.dispatchTimer = null;
      this.busByDevice.delete(bus.physicalBusKey);
      if (this.busKeyByTopicId.get(bus.topicDeviceId) === bus.physicalBusKey) {
        this.busKeyByTopicId.delete(bus.topicDeviceId);
      }
      this.metrics.staleMappingCleanups += 1;
      return true;
    }

    this.scheduleDispatch(bus);
    this.scheduleBusWakeup(bus);
    return true;
  }

  private scheduleDispatch(bus: DeviceBusState) {
    if (this.shuttingDown || !this.mqttConnected) return;
    if (bus.inFlight || bus.writePreparing || (bus.writeQueue.length === 0 && bus.readQueue.length === 0)) return;
    if (bus.dispatchScheduled) return;

    const nowMono = performance.now();
    const waitMs = Math.max(0, Math.ceil(bus.guardUntilMonoMs - nowMono));
    bus.dispatchScheduled = true;

    const runNext = () => {
      bus.dispatchTimer = null;
      bus.dispatchScheduled = false;
      if (this.shuttingDown || !this.mqttConnected) return;
      if (bus.inFlight || bus.writePreparing || (bus.writeQueue.length === 0 && bus.readQueue.length === 0)) return;
      if (!this.isGatewaySubscriptionReady(bus.topicDeviceId)) {
        // Wait for SUBACK readiness before dispatching queued hardware writes/reads
        return;
      }
      if (this.hasActiveVerificationReservation(bus)) {
        bus.dispatchScheduled = true;
        bus.dispatchTimer = setTimeout(() => {
          bus.dispatchTimer = null;
          bus.dispatchScheduled = false;
          this.scheduleDispatch(bus);
        }, 25);
        return;
      }

      const hasWrite = bus.writeQueue.length > 0;
      // Scheduler-controlled fairness: after maxWriteBurst writes, yield once if a due slave needs polling
      if (hasWrite && bus.consecutiveWrites >= this.maxWriteBurst) {
        const busDevices = this.getBusDevices(bus.physicalBusKey);
        const dueSlave = selectNextDueDevice(busDevices, Date.now(), bus.lastPolledDeviceId);
        bus.consecutiveWrites = 0;
        if (dueSlave) {
          this.scheduleBusWakeup(bus, 0);
          return;
        }
      }

      if (this.globalInFlight >= this.maxGlobalInFlight) {
        bus.dispatchScheduled = true;
        bus.dispatchTimer = setTimeout(() => {
          bus.dispatchTimer = null;
          bus.dispatchScheduled = false;
          this.scheduleDispatch(bus);
        }, 25);
        return;
      }

      if (hasWrite) {
        const tokenWaitMs = this.rateLimiter.msUntilNextToken('register_write');
        if (tokenWaitMs > 0) {
          bus.dispatchScheduled = true;
          bus.dispatchTimer = setTimeout(() => {
            bus.dispatchTimer = null;
            bus.dispatchScheduled = false;
            this.scheduleDispatch(bus);
          }, Math.max(10, tokenWaitMs));
          return;
        }

        const next = bus.writeQueue.shift();
        if (!next) return;
        if (next.connectionEpoch !== this.connectionEpoch) {
          next.cancel('Connection epoch changed — stale command cancelled');
          this.scheduleDispatch(bus);
          return;
        }
        bus.consecutiveWrites += 1;
        void next.run().catch(() => { });
        return;
      }

      const nextRead = bus.readQueue.shift();
      if (!nextRead) return;
      if (nextRead.deadlineTimer) {
        clearTimeout(nextRead.deadlineTimer);
        nextRead.deadlineTimer = null;
      }
      if (nextRead.connectionEpoch !== this.connectionEpoch) {
        nextRead.cancel('Connection epoch changed — stale read cancelled');
        this.scheduleDispatch(bus);
        return;
      }
      if (performance.now() > nextRead.deadlineMonoMs) {
        nextRead.cancel('Manual read queue deadline expired');
        this.scheduleDispatch(bus);
        return;
      }
      const readTokenWait = this.rateLimiter.msUntilNextToken('manual_read');
      if (readTokenWait > 0) {
        bus.readQueue.unshift(nextRead);
        bus.dispatchScheduled = true;
        bus.dispatchTimer = setTimeout(() => {
          bus.dispatchTimer = null;
          bus.dispatchScheduled = false;
          this.scheduleDispatch(bus);
        }, Math.max(10, readTokenWait));
        return;
      }
      void nextRead.run().catch(() => { });
    };

    if (waitMs > 0) {
      bus.dispatchTimer = setTimeout(runNext, waitMs);
    } else {
      queueMicrotask(runNext);
    }
  }

  private formatHex(buf: Buffer): string {
    return Array.from(buf)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ');
  }

  private pushModbusLog(entry: Omit<ModbusPacketLog, 'id' | 'ts' | 'topicDeviceId'> & { topicDeviceId?: string }) {
    if (this.modbusLogs.length >= 300) {
      this.modbusLogs.shift();
    }
    const parts = entry.topic.split('/');
    const modbusIdx = parts.indexOf('MODBUS');
    const inferredDev =
      entry.topicDeviceId ?? (modbusIdx >= 1 ? parts[modbusIdx - 1] : parts[0] || '');
    this.modbusLogs.push({
      id: ++this.logSeq,
      ts: new Date().toISOString(),
      topicDeviceId: inferredDev,
      ...entry,
    });
  }

  async getModbusLogs(scope = 'registered', topicDeviceId?: string) {
    const settings = await this.getBrokerSettings();
    const devices = await this.deviceRepo.find({
      where: { deletedAt: IsNull() },
      order: { name: 'ASC' },
    });
    const deviceSummaries = devices.map((d) => ({
      id: d.id,
      name: d.name,
      macAddress: d.macAddress,
      topicDeviceId: this.resolveTopicDeviceId(d),
      slaveAddress: d.slaveAddress,
      baudrate: d.baudrate,
      dataBits: d.dataBits,
      parity: d.parity,
      stopBits: d.stopBits,
      connectionStatus: d.connectionStatus,
    }));
    const registeredIds = new Set(deviceSummaries.map((d) => d.topicDeviceId));

    let filtered = [...this.modbusLogs].reverse();
    if (topicDeviceId && topicDeviceId.trim()) {
      const target = topicDeviceId.trim();
      filtered = filtered.filter((l) => l.topicDeviceId === target);
    } else if (scope === 'registered') {
      filtered = filtered.filter((l) => registeredIds.has(l.topicDeviceId));
    }

    return {
      status: this.getStatusSummary(),
      mqttHost: process.env.MQTT_HOST || settings.mqttHost,
      mqttPort: Number(process.env.MQTT_PORT || settings.mqttPort),
      devices: deviceSummaries,
      logs: filtered.slice(0, 100),
    };
  }

  async publishMqttCommand(
    dto: {
      topic: string;
      payload: string;
      format: 'hex' | 'json' | 'text';
      qos?: number;
      retain?: boolean;
    },
    user?: AuthUser,
  ) {
    if (!this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    const topic = (dto.topic || '').trim();
    if (!topic) throw new BadRequestException('Topic is required');

    const format = dto.format || 'text';
    const rawPayload = dto.payload ?? '';
    let buf: Buffer;
    let decodedSummary = '';

    if (format === 'hex') {
      const tokens = rawPayload.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) throw new BadRequestException('Hex payload is empty');
      const bytes: number[] = [];
      for (const tok of tokens) {
        if (!/^[0-9a-fA-F]{2}$/.test(tok)) {
          throw new BadRequestException(`Invalid hex byte: "${tok}"`);
        }
        bytes.push(parseInt(tok, 16));
      }
      buf = Buffer.from(bytes);
      const dec = decodeModbusRtuResponse(buf);
      decodedSummary = dec.valid
        ? `Manual HEX (${bytes.length}B • CRC OK • Slave ${dec.slaveId} FC0${dec.functionCode})`
        : `Manual HEX (${bytes.length}B)`;
    } else if (format === 'json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawPayload);
      } catch {
        throw new BadRequestException('Invalid JSON payload');
      }
      const canonical = JSON.stringify(parsed);
      buf = Buffer.from(canonical, 'utf-8');
      decodedSummary = `Manual JSON (${buf.length}B): ${canonical.slice(0, 80)}`;
    } else {
      buf = Buffer.from(rawPayload, 'utf-8');
      decodedSummary = `Manual Text (${buf.length}B): ${rawPayload.slice(0, 80)}`;
    }

    const qos: 0 | 1 = dto.qos === 1 ? 1 : 0;
    const retain = Boolean(dto.retain);

    // Protect owned physical RS485 buses: route /MODBUS/REQ/ through managed transaction engine
    const reqParts = topic.split('/');
    const reqModbusIdx = reqParts.indexOf('MODBUS');
    if (reqModbusIdx >= 1 && reqParts[reqModbusIdx + 1] === 'REQ') {
      if (retain) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('Retained MQTT messages are forbidden on hardware REQ topics');
      }
      if (format !== 'hex') {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('Hardware MODBUS/REQ commands must use binary HEX format');
      }
      const parsedReq = decodeModbusRtuRequest(buf);
      if (!parsedReq.valid) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException(parsedReq.error || 'Invalid or unsupported Modbus RTU request');
      }
      const isPlainReq = reqParts.length === reqModbusIdx + 2;
      const isParamReq = reqParts.length === reqModbusIdx + 7;
      if (!isPlainReq && !isParamReq) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('Invalid MODBUS/REQ topic format');
      }
      const targetTid = reqParts[reqModbusIdx - 1];
      const topicSlave = isParamReq ? Number(reqParts[reqModbusIdx + 2]) : parsedReq.slaveId;
      const topicBaud = isParamReq ? Number(reqParts[reqModbusIdx + 3]) : 0;
      const topicBits = isParamReq ? Number(reqParts[reqModbusIdx + 4]) : 0;
      const topicParity = isParamReq ? Number(reqParts[reqModbusIdx + 5]) : 0;
      const topicStop = isParamReq ? Number(reqParts[reqModbusIdx + 6]) : 0;
      if (isParamReq && topicSlave !== parsedReq.slaveId) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('Topic slave ID does not match Modbus RTU payload slave ID');
      }
      const allDevices = await this.deviceRepo.find({ where: { deletedAt: IsNull() } });
      const targetDev = allDevices.find(
        (d) =>
          d.isEnabled !== false &&
          this.resolveTopicDeviceId(d) === targetTid &&
          (Number(d.slaveAddress) || 1) === parsedReq.slaveId,
      );
      if (!targetDev) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException(
          `Untracked or disabled target "${targetTid}" slave ${parsedReq.slaveId}; raw hardware REQ rejected`,
        );
      }
      if (
        isParamReq &&
        (topicBaud !== (targetDev.baudrate || 9600) ||
          topicBits !== (targetDev.dataBits || 8) ||
          topicParity !== (targetDev.parity ?? 0) ||
          topicStop !== (targetDev.stopBits || 1))
      ) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('Topic serial settings do not match configured device parameters');
      }
      const logicalAddr = fromModbusWireAddress(parsedReq.wireAddress, this.wireMode);
      if (logicalAddr < 0 || logicalAddr >= 1000) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException(`Register address ${logicalAddr} out of bounds (0..999)`);
      }
      if (parsedReq.functionCode === 3 && logicalAddr + parsedReq.qtyOrValue > 1000) {
        this.metrics.diagRejected += 1;
        throw new BadRequestException('FC03 register range exceeds 1000-register bounds');
      }
      if (parsedReq.functionCode === 3) {
        const registers = await this.readRegisters(targetDev, logicalAddr, parsedReq.qtyOrValue, {
          purpose: 'manual_read',
          queueIfBusy: true,
        });
        return {
          published: true,
          managed: true,
          fc: 3,
          deviceId: targetDev.id,
          address: logicalAddr,
          registers,
          topic,
          format,
          bytes: buf.length,
        };
      }
      const customEntry = Array.isArray(targetDev.customRegisterBank)
        ? targetDev.customRegisterBank.find((c) => c.address === logicalAddr)
        : undefined;
      assertRegisterWriteSafety(
        logicalAddr,
        parsedReq.qtyOrValue,
        customEntry?.access,
        customEntry?.dataType,
      );
      const writeResult = await this.writeRegister(
        targetDev,
        logicalAddr,
        parsedReq.qtyOrValue,
        true,
        user
          ? {
            userId: user.userId,
            username: user.username,
            authorizeBeforeDispatch: () =>
              revalidateDbAuthorization({
                dataSource: this.dataSource,
                user,
                deviceId: targetDev.id,
                expectedTowerId: targetDev.towerId,
                requireSuperAdmin: true,
                registerAddress: logicalAddr,
              }),
          }
          : undefined,
      );
      return {
        published: writeResult.status !== 'rejected' && writeResult.status !== 'cancelled',
        managed: true,
        fc: 6,
        deviceId: targetDev.id,
        address: logicalAddr,
        writeResult,
        topic,
        format,
        bytes: buf.length,
      };
    }

    await new Promise<void>((resolve, reject) => {
      this.publishControlled(
        'diagnostic',
        topic,
        buf,
        { qos, retain, expectedEpoch: this.connectionEpoch },
        (err) => {
          if (err) return reject(err);
          resolve();
        },
      );
    });
    this.pushModbusLog({
      direction: 'OUT',
      kind: topic.endsWith('/MODBUS/REQ') || topic.includes('/MODBUS/REQ/') ? 'REQ' : 'RAW',
      topic,
      hex: this.formatHex(buf),
      textPreview: format !== 'hex' ? rawPayload.slice(0, 120) : undefined,
      decodedSummary,
    });

    return { published: true, topic, format, bytes: buf.length };
  }

  async sendModbusQuickCommand(
    dto: {
      deviceId: string;
      fc: number;
      address: number;
      qtyOrValue: number;
    },
    user?: AuthUser,
  ) {
    const dev = await this.deviceRepo.findOne({
      where: { id: dto.deviceId, deletedAt: IsNull() },
    });
    if (!dev) throw new BadRequestException('Device not found');
    const fc = Number(dto.fc);
    const addr = Number(dto.address);
    const qv = Number(dto.qtyOrValue);
    if (fc === 3) {
      const regs = await this.readRegisters(dev, addr, Math.min(125, Math.max(1, qv)));
      return { ok: true, fc: 3, address: addr, registers: regs };
    }
    if (fc === 6) {
      const customEntry = Array.isArray(dev.customRegisterBank)
        ? dev.customRegisterBank.find((c) => c.address === addr)
        : undefined;
      assertRegisterWriteSafety(addr, qv, customEntry?.access, customEntry?.dataType);
      const res = await this.writeRegister(
        dev,
        addr,
        qv,
        true,
        user
          ? {
            userId: user.userId,
            username: user.username,
            authorizeBeforeDispatch: () =>
              revalidateDbAuthorization({
                dataSource: this.dataSource,
                user,
                deviceId: dev.id,
                expectedTowerId: dev.towerId,
                requireSuperAdmin: true,
                registerAddress: addr,
              }),
          }
          : undefined,
      );
      return { ok: res.verified, fc: 6, address: addr, ...res };
    }
    throw new BadRequestException('Only FC03 (Read) and FC06 (Write) are supported');
  }

  clearModbusLogs() {
    this.modbusLogs.length = 0;
    this.unsolicitedResponses.length = 0;
    return { cleared: true };
  }

  getQueueDiagnostics() {
    const nowWall = Date.now();
    const nowMono = performance.now();
    const buses = Array.from(this.busByDevice.values()).map((bus) => {
      const guardRemainingMs = Math.max(0, Math.ceil(bus.guardUntilMonoMs - nowMono));
      const inFlight = bus.inFlight
        ? {
            deviceId: bus.inFlight.deviceId,
            slaveId: bus.inFlight.slaveId,
            fc: bus.inFlight.fc,
            startAddr: bus.inFlight.startAddr,
            qtyOrVal: bus.inFlight.qtyOrVal,
            elapsedMs: Math.max(0, Math.round(nowMono - bus.inFlight.sentMonoMs)),
          }
        : null;
      return {
        physicalBusKey: bus.physicalBusKey,
        topicDeviceId: bus.topicDeviceId,
        lastPolledDeviceId: bus.lastPolledDeviceId,
        inFlight,
        guardRemainingMs,
        writeQueueDepth: bus.writeQueue.length,
        readQueueDepth: bus.readQueue.length,
        consecutiveTimeouts: bus.consecutiveTimeouts,
        lastSeenMs: bus.lastSeenMs > 0 ? bus.lastSeenMs : null,
      };
    });

    const allDevices = Array.from(this.deviceStates.values());
    const activeAuto = allDevices
      .filter((d) => d.isEnabled && d.autoPolling && !d.rangePollIntent?.active)
      .sort((a, b) => {
        const aDue = a.nextPollAtMs <= nowWall;
        const bDue = b.nextPollAtMs <= nowWall;
        if (aDue !== bDue) return aDue ? -1 : 1;
        if (aDue && bDue) {
          const bus = this.busByDevice.get(a.physicalBusKey);
          const lastDev = bus?.lastPolledDeviceId
            ? this.deviceStates.get(bus.lastPolledDeviceId)
            : undefined;
          if (lastDev && a.physicalBusKey === b.physicalBusKey) {
            const aAfter =
              a.slaveAddress > lastDev.slaveAddress ||
              (a.slaveAddress === lastDev.slaveAddress &&
                a.deviceId.localeCompare(lastDev.deviceId) > 0);
            const bAfter =
              b.slaveAddress > lastDev.slaveAddress ||
              (b.slaveAddress === lastDev.slaveAddress &&
                b.deviceId.localeCompare(lastDev.deviceId) > 0);
            if (aAfter !== bAfter) return aAfter ? -1 : 1;
          }
          return (
            a.slaveAddress - b.slaveAddress ||
            a.deviceId.localeCompare(b.deviceId)
          );
        }
        return (
          a.nextPollAtMs - b.nextPollAtMs ||
          a.slaveAddress - b.slaveAddress ||
          a.deviceId.localeCompare(b.deviceId)
        );
      });

    const queueOrderMap = new Map<string, number>();
    activeAuto.forEach((d, idx) => queueOrderMap.set(d.deviceId, idx + 1));

    const devices = allDevices
      .map((d) => {
        const bus = this.busByDevice.get(d.physicalBusKey);
        const isInFlight = bus?.inFlight?.deviceId === d.deviceId;
        const nextPollInMs = d.isEnabled && d.autoPolling
          ? Math.max(0, Math.round(d.nextPollAtMs - nowWall))
          : null;

        const storeSnap = this.stateStore.getDeviceSnapshot(d.deviceId);
        let offlineReason: string | null = null;
        if (!d.isEnabled) {
          offlineReason = 'Device is disabled';
        } else if (!d.autoPolling) {
          offlineReason = 'Polling paused by user (autoPolling OFF)';
        } else if (d.availability === 'offline') {
          offlineReason = d.lastErrorCode
            ? `${d.lastErrorCode} (${d.consecutiveTimeouts} consecutive timeouts; backoff ${Math.round((d.currentRecoveryIntervalMs ?? d.effectiveIntervalMs) / 1000)}s)`
            : `No response after ${d.consecutiveTimeouts} consecutive timeouts`;
        } else if (d.availability === 'degraded' || d.availability === 'recovering') {
          offlineReason = d.lastErrorCode
            ? `${d.lastErrorCode} (${d.consecutiveTimeouts} timeout(s))`
            : `Intermittent / slow responses (${d.consecutiveTimeouts} timeout(s))`;
        } else if (d.availability === 'initializing' && !d.lastSuccessAtMs) {
          offlineReason = 'Awaiting first valid response from slave';
        }

        return {
          deviceId: d.deviceId,
          name: `Slave ${d.slaveAddress}`,
          slaveAddress: d.slaveAddress,
          topicDeviceId: d.topicDeviceId,
          physicalBusKey: d.physicalBusKey,
          isEnabled: d.isEnabled,
          autoPolling: d.autoPolling,
          availability: d.availability,
          connectionStatus: storeSnap?.connectionStatus ?? d.availability,
          isInFlight,
          queuePosition: queueOrderMap.get(d.deviceId) ?? null,
          nextPollInMs,
          fetchingIntervalMs: d.fetchingIntervalMs,
          effectiveIntervalMs: d.effectiveIntervalMs,
          pollingIntervalMs: d.effectiveTiming?.pollingIntervalMs ?? d.effectiveIntervalMs,
          pollResponseTimeoutMs: d.effectiveTiming?.pollResponseTimeoutMs ?? this.pollTimeoutMs,
          lateResponseGraceMs: d.effectiveTiming?.lateResponseGraceMs ?? this.lateResponseGraceMs,
          lastAttemptAtMs: d.lastAttemptAtMs ?? null,
          lastSuccessAtMs: d.lastSuccessAtMs ?? null,
          lastRttMs: d.lastLatencyMs ?? null,
          averageRttMs: d.averageRttMs ?? null,
          p95RttMs: d.p95RttMs ?? null,
          consecutiveTimeouts: d.consecutiveTimeouts,
          lastError: d.lastErrorCode ?? null,
          offlineReason,
        };
      })
      .sort((a, b) => {
        if (a.isInFlight !== b.isInFlight) return a.isInFlight ? -1 : 1;
        if (a.queuePosition !== null && b.queuePosition !== null) {
          return a.queuePosition - b.queuePosition;
        }
        if (a.queuePosition !== null) return -1;
        if (b.queuePosition !== null) return 1;
        return a.slaveAddress - b.slaveAddress;
      });

    return {
      mqttConnected: this.mqttConnected,
      loraTurnaroundMs: this.loraTurnaroundMs,
      postTimeoutGuardMs: this.postTimeoutGuardMs,
      lateResponseGraceMs: this.lateResponseGraceMs,
      buses,
      devices,
      recentLogs: [...(this.modbusLogs ?? [])].reverse().slice(0, 25),
      unsolicitedResponses: [...(this.unsolicitedResponses ?? [])].reverse(),
    };
  }

  async getLearningDashboardSummary() {
    const nowMs = Date.now();
    const nowMono = performance.now();
    const snaps = this.stateStore.sensorValidator.getAllLearningSnapshots(nowMs, nowMono);
    const dbDevs = await this.deviceRepo.find({
      where: { deletedAt: IsNull() },
      relations: ['tower'],
    });
    const devMap = new Map(dbDevs.map((d) => [d.id, d]));

    const sensors = snaps.map((s) => {
      const dev = devMap.get(s.identity.deviceId);
      const slotCfg = Array.isArray(dev?.sensorSlots)
        ? dev!.sensorSlots.find((sl: any) => Number(sl.slotNumber) === s.identity.sensorSlot)
        : null;
      return {
        deviceId: s.identity.deviceId,
        gatewayId: s.identity.gatewayId,
        tankId: s.identity.tankId,
        towerName: (dev as any)?.tower?.name ?? dev?.name ?? '',
        slaveAddress: dev?.slaveAddress ?? '',
        tankName: slotCfg?.tankName ?? `Tank ${s.identity.sensorSlot}`,
        sensorSlot: s.identity.sensorSlot,
        connectivity: s.connectivity,
        quality: s.quality,
        learningState: s.learningState,
        relearningRequired: s.relearningRequired,
        learningStartedAtIst: s.learningStartedAtMs ? formatIstDateTime12h(s.learningStartedAtMs) : null,
        learningCompletedAtIst: s.learningCompletedAtMs ? formatIstDateTime12h(s.learningCompletedAtMs) : null,
        elapsedLearningMs: s.elapsedLearningMs,
        remainingLearningMs: s.remainingLearningMs,
        progressPct: s.progressPct,
        totalObservations: s.totalObservations,
        qualifiedObservations: s.qualifiedObservations,
        rejectedObservations: s.rejectedObservations,
        communicationFailures: s.communicationFailures,
        offlineDurationMs: s.offlineDurationMs,
        lastValidAtIst: s.lastValidAtMs ? formatIstDateTime12h(s.lastValidAtMs) : null,
        lastRawValue1: s.lastRawValue1,
        lastRawPct: s.lastRawPct,
        lastKnownGoodPct: s.lastKnownGood?.waterLevelPct ?? null,
        lastRejectionReason: s.lastRejectionReason,
        insufficientReason: s.insufficientReason,
        confidence: s.learnedProfile?.confidence ?? 0,
      };
    });

    return {
      generatedAtIst: formatIstDateTime12h(nowMs),
      totalSensors: sensors.length,
      learnedCount: sensors.filter((x) => x.learningState === 'LEARNED').length,
      initialLearningCount: sensors.filter((x) => x.learningState === 'INITIAL_LEARNING').length,
      recoveryLearningCount: sensors.filter((x) => x.learningState === 'RECOVERY_LEARNING').length,
      insufficientCount: sensors.filter((x) => x.learningState === 'LEARNING_INSUFFICIENT_DATA').length,
      offlineCount: sensors.filter((x) => x.connectivity === 'OFFLINE' || x.quality === 'OFFLINE').length,
      sensors,
    };
  }

  triggerSensorRelearn(deviceId: string, sensorSlot: number) {
    const st = this.stateStore.getDeviceSnapshot(deviceId);
    const rt = this.deviceStates.get(deviceId);
    if (!st && !rt) {
      throw new BadRequestException('Device not tracked in active engine');
    }
    const snaps = this.stateStore.sensorValidator.getAllLearningSnapshots();
    const match = snaps.find(
      (s) => s.identity.deviceId === deviceId && s.identity.sensorSlot === sensorSlot,
    );
    if (!match) {
      throw new BadRequestException('Configured sensor slot not found');
    }
    return this.stateStore.sensorValidator.triggerManualRelearn(match.identity);
  }

  async resetSensorLearning(dto: {
    mode: 'selected' | 'all';
    sensors?: Array<{ deviceId: string; sensorSlot: number }>;
  }) {
    const snaps = this.stateStore.sensorValidator.getAllLearningSnapshots();
    const targetKeys = new Set(
      (dto.sensors ?? []).map((s) => `${String(s.deviceId)}::${Number(s.sensorSlot)}`),
    );
    const targets =
      dto.mode === 'all'
        ? snaps
        : snaps.filter((s) =>
            targetKeys.has(`${s.identity.deviceId}::${s.identity.sensorSlot}`),
          );

    if (dto.mode === 'selected' && targets.length === 0) {
      throw new BadRequestException('No matching configured sensors selected for learning reset');
    }

    const nowMs = Date.now();
    const resetResults = [];
    for (const t of targets) {
      const rt = this.deviceStates.get(t.identity.deviceId);
      const autoPolling = Boolean(rt?.isEnabled && rt?.autoPolling);
      const snap = this.stateStore.sensorValidator.resetSensorLearning(
        t.identity,
        nowMs,
        undefined,
        autoPolling,
      );
      resetResults.push(snap);
      try {
        await this.deviceRepo.manager.query(
          `DELETE FROM "sensor_learning_profiles" WHERE "device_id" = ? AND "sensor_slot" = ?`,
          [t.identity.deviceId, t.identity.sensorSlot],
        );
      } catch {
        // Non-fatal if table does not exist in isolated unit tests
      }
    }

    return {
      ok: true,
      mode: dto.mode,
      resetCount: resetResults.length,
      sensors: resetResults.map((s) => ({
        deviceId: s.identity.deviceId,
        sensorSlot: s.identity.sensorSlot,
        learningState: s.learningState,
        profileVersion: s.profileVersion,
      })),
    };
  }

  async updatePollingSelection(dto: {
    mode: 'set_devices' | 'only_selected' | 'resume_all' | 'pause_all';
    deviceIds?: string[];
    autoPolling?: boolean;
  }) {
    const all = await this.deviceRepo.find({ where: { deletedAt: IsNull() } });
    const idSet = new Set((dto.deviceIds ?? []).map((x) => String(x)));
    const updated: Device[] = [];

    for (const dev of all) {
      let nextAuto = dev.autoPolling;
      if (dto.mode === 'resume_all') {
        nextAuto = true;
      } else if (dto.mode === 'pause_all') {
        nextAuto = false;
      } else if (dto.mode === 'only_selected') {
        nextAuto = idSet.has(dev.id);
      } else if (dto.mode === 'set_devices' && idSet.has(dev.id)) {
        nextAuto = Boolean(dto.autoPolling);
      }
      if (nextAuto !== dev.autoPolling) {
        dev.autoPolling = nextAuto;
        updated.push(dev);
      }
    }

    if (updated.length > 0) {
      await this.deviceRepo.save(updated);
      const nowMs = Date.now();
      const touchedBuses = new Set<DeviceBusState>();
      for (const dev of updated) {
        this.onDeviceUpserted(dev);
        if (dev.autoPolling) {
          const rt = this.deviceStates.get(dev.id);
          if (rt) {
            rt.nextPollAtMs = nowMs;
            rt.currentRecoveryIntervalMs = null;
            const bus = this.busByDevice.get(rt.physicalBusKey);
            if (bus) touchedBuses.add(bus);
          }
        }
      }
      for (const bus of touchedBuses) {
        this.scheduleBusWakeup(bus, 0);
      }
    }

    if (
      dto.mode === 'resume_all' ||
      (dto.mode === 'set_devices' && dto.autoPolling) ||
      (dto.mode === 'only_selected' && idSet.size > 0)
    ) {
      await this.setPersistedAutoConnect(true);
    }

    return this.getQueueDiagnostics();
  }

  updateLoraGuard(loraTurnaroundMs: number) {
    const parsed = Number(loraTurnaroundMs);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5000) {
      throw new BadRequestException('loraTurnaroundMs must be between 0 and 5000 ms');
    }
    this.loraTurnaroundMs = Math.round(parsed);
    return { ok: true, loraTurnaroundMs: this.loraTurnaroundMs };
  }

  private recordEcho(topic: string, frame: Buffer) {
    const key = `${topic}|${frame.toString('hex')}`;
    if (this.recentSentReqKeys.size >= 500) {
      const oldest = this.recentSentReqKeys.keys().next().value;
      if (oldest) this.recentSentReqKeys.delete(oldest);
    }
    this.recentSentReqKeys.set(key, Date.now() + 30000);
  }

  getDiagnosticSessionStatus() {
    if (!this.diagSession || !this.diagSession.active) {
      return { active: false, topicFilter: null, expiresAt: null };
    }
    return {
      active: true,
      topicFilter: this.diagSession.topicFilter,
      expiresAt: new Date(this.diagSession.expiresAtMs).toISOString(),
    };
  }

  startDiagnosticSession(dto?: { topicFilter?: string; ttlMs?: number }) {
    if (this.shuttingDown || !this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    this.stopDiagnosticSession();
    const filter = (dto?.topicFilter || '+/MODBUS/#').trim() || '+/MODBUS/#';
    const ttl = Math.min(this.maxDiagTtlMs, Math.max(5000, Number(dto?.ttlMs || this.maxDiagTtlMs)));
    const expiresAtMs = Date.now() + ttl;
    this.subscribeTopic(filter);
    const timer = setTimeout(() => {
      this.stopDiagnosticSession();
    }, ttl);
    timer.unref?.();
    this.diagSession = { active: true, topicFilter: filter, expiresAtMs, timer };
    return this.getDiagnosticSessionStatus();
  }

  stopDiagnosticSession() {
    if (this.diagSession) {
      if (this.diagSession.timer) clearTimeout(this.diagSession.timer);
      const filter = this.diagSession.topicFilter;
      this.diagSession.active = false;
      this.diagSession = null;
      if (this.client?.connected && !this.gatewaySubRefCount.has(filter)) {
        this.client.unsubscribe(filter);
      }
    }
    return { active: false };
  }

  private scheduleReconnect() {
    if (this.shuttingDown || this.explicitDisconnect || this.reconnectTimer) return;
    const delayMs = this.reconnectPolicy.nextDelayMs();
    this.metrics.reconnects += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shuttingDown || this.explicitDisconnect) return;
      void this.connect(this.customClientFactory).catch(() => {
        this.scheduleReconnect();
      });
    }, delayMs);
  }

  private async setPersistedAutoConnect(enabled: boolean): Promise<void> {
    if (this.isTestIsolationMode()) return;
    try {
      const settings = await this.getBrokerSettings();
      if (settings.autoConnectEnabled !== enabled) {
        settings.autoConnectEnabled = enabled;
        await this.brokerRepo.save(settings);
      }
    } catch {
      // Non-fatal if database is unavailable during shutdown
    }
  }

  async connect(customClientFactory?: (url: string, opts: mqtt.IClientOptions) => MqttClient) {
    if (
      !this.isTestIsolationMode() &&
      CommunicationService.activeEngine &&
      CommunicationService.activeEngine !== this
    ) {
      throw new BadRequestException('Duplicate CommunicationService engine in same process');
    }
    CommunicationService.activeEngine = this;

    const settings = await this.getBrokerSettings();
    const host = this.isTestIsolationMode()
      ? process.env.MQTT_HOST || '127.0.0.1'
      : process.env.MQTT_HOST || settings.mqttHost;
    this.assertTestBrokerSafe(host);
    const port = Number(process.env.MQTT_PORT || settings.mqttPort);
    const useTls = process.env.MQTT_TLS === 'true';
    const username = process.env.MQTT_USERNAME || undefined;
    const password = process.env.MQTT_PASSWORD || undefined;
    this.wireMode =
      settings.wireAddressingMode === 'one-based' ? 'one-based' : 'zero-based';

    this.disconnectInternal(false);
    this.explicitDisconnect = false;
    this.shuttingDown = false;
    this.ensureReconnectWatchdog();
    if (!customClientFactory) {
      await this.setPersistedAutoConnect(true);
    }
    this.customClientFactory = customClientFactory;
    this.connectionEpoch += 1;

    const configuredId = process.env.MQTT_CLIENT_ID || settings.clientId;
    const effectiveClientId =
      configuredId && configuredId !== 'SAARK_PLATFORM_21D3599C'
        ? configuredId
        : this.instanceClientId;

    const url = `${useTls ? 'mqtts' : 'mqtt'}://${host}:${port}`;
    this.logger.log(`Connecting MQTT 3.1.1 client to ${url} (clientId=${effectiveClientId})`);

    const opts: mqtt.IClientOptions = {
      clientId: effectiveClientId,
      protocolVersion: 4,
      keepalive: settings.keepAliveSeconds || 60,
      clean: true,
      reconnectPeriod: 0, // Controlled single reconnect loop via MqttReconnectPolicy
      resubscribe: false, // Application-managed reference-counted subscriptions only
      queueQoSZero: false,
      username,
      password,
    };
    this.client = customClientFactory
      ? customClientFactory(url, opts)
      : mqtt.connect(url, opts);

    this.client.on('connect', () => {
      this.mqttConnected = true;
      this.mqttError = null;
      this.metrics.lastConnectedAtMs = Date.now();
      this.reconnectPolicy.reset();
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.logger.log(`Connected to MQTT broker ${host}:${port}`);
      // Do NOT subscribe to +/MODBUS/# on normal startup (ISS-03), even if legacy settings exist
      this.syncOwnedDevicesAndPoll().catch(() => { });
    });

    this.client.on('reconnect', () => {
      this.metrics.reconnects += 1;
    });

    this.client.on('close', () => {
      this.mqttConnected = false;
      this.scheduleReconnect();
    });

    this.client.on('offline', () => {
      this.mqttConnected = false;
      this.scheduleReconnect();
    });

    this.client.on('end', () => {
      this.mqttConnected = false;
      this.scheduleReconnect();
    });

    this.client.on('error', (err) => {
      this.mqttError = err.message;
      this.mqttConnected = false;
      this.scheduleReconnect();
    });

    this.client.on('message', (topic, buf, packet) => {
      this.handleIncomingMqtt(topic, buf, packet);
    });

    return this.getStatusSummary();
  }

  disconnect() {
    this.disconnectInternal(true);
    void this.setPersistedAutoConnect(false);
  }

  private disconnectInternal(explicit: boolean) {
    if (explicit) {
      this.explicitDisconnect = true;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopDiagnosticSession();
    this.connectionEpoch += 1;
    // Separate MQTT disconnect from DB recovery lifecycle (GB-PENDING-03): do not cancel stateStore timers here.
    for (const sub of this.gatewaySubState.values()) {
      if (sub.retryTimer) clearTimeout(sub.retryTimer);
    }
    this.gatewaySubState.clear();
    this.expiredTxLedgerByBus.clear();
    // Pause active range-poll timers on disconnect, preserving user-active intents for reconnect recovery
    for (const [devId, rp] of this.rangePollByDevice.entries()) {
      if (rp.timer) clearTimeout(rp.timer);
      rp.timer = null;
      if (rp.stoppedByUser) {
        this.rangePollByDevice.delete(devId);
      }
    }
    this.gatewaySubRefCount.clear();
    for (const st of this.busByDevice.values()) {
      if (st.pollTimer) clearTimeout(st.pollTimer);
      st.pollTimer = null;
      if (st.dispatchTimer) clearTimeout(st.dispatchTimer);
      st.dispatchTimer = null;
      st.dispatchScheduled = false;
      st.consecutiveWrites = 0;
      st.guardUntilMs = 0;
      st.guardUntilMonoMs = 0;
      st.verificationReservation = null;
      while (st.writeQueue.length > 0) {
        const queued = st.writeQueue.shift()!;
        this.metrics.writesCancelled += 1;
        queued.cancel('MQTT disconnected before dispatch');
      }
      while (st.readQueue.length > 0) {
        const qRead = st.readQueue.shift()!;
        if (qRead.deadlineTimer) clearTimeout(qRead.deadlineTimer);
        qRead.cancel('MQTT disconnected before dispatch');
      }
      if (st.inFlight) {
        this.releaseInFlight(
          st,
          st.inFlight,
          'aborted',
          'MQTT disconnected',
          undefined,
          new Error('MQTT disconnected'),
        );
      }
    }
    if (this.client) {
      this.client.end(true);
      this.client = null;
    }
    this.mqttConnected = false;
    this.writeCommands.recoverInterruptedOnRestart();
  }

  /**
   * Handles incoming MQTT frames.
   * Note: Standard Modbus RTU FC03 responses contain no wire transaction ID or
   * starting register address; correlation relies on strict single-in-flight
   * bus ownership, monotonic deadlines, and bounded expired-transaction grace ledgers.
   */
  private handleIncomingMqtt(
    topic: string,
    buf: Buffer,
    packet?: { retain?: boolean; dup?: boolean; qos?: number },
  ) {
    const parts = topic.split('/');
    const modbusIdx = parts.indexOf('MODBUS');
    if (modbusIdx < 1) return;
    const topicDeviceId = parts[modbusIdx - 1];
    const kind = parts[modbusIdx + 1];
    const topicSlave = Number(parts[modbusIdx + 2] || 0);

    // Ignore unowned gateway traffic unless an authorized diagnostic session is active
    const isOwnedGateway = this.busKeyByTopicId.has(topicDeviceId);
    if (!isOwnedGateway && !this.diagSession?.active) {
      this.metrics.ignoredUnowned += 1;
      return;
    }

    if (kind === 'REQ') {
      const key = `${topic}|${buf.toString('hex')}`;
      const exp = this.recentSentReqKeys.get(key);
      if (exp && exp > Date.now()) {
        this.recentSentReqKeys.delete(key);
        return;
      }
      this.metrics.foreignReq += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'FOREIGN_REQ',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Foreign REQ (Slave ${topicSlave}) — another poller detected!`,
      });
      if (Date.now() - this.lastForeignWarnMs >= 5000) {
        this.lastForeignWarnMs = Date.now();
        this.logger.warn(`Foreign MODBUS/REQ detected on ${topic}`);
      }
      return;
    }

    if (kind !== 'RES') return;
    this.metrics.resIn += 1;

    // Quarantine MQTT retained responses: retained frames are stale broker state,
    // never live RS485 responses to an active transaction.
    if (packet?.retain) {
      this.metrics.invalidRes += 1;
      this.metrics.unmatchedRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: 'Quarantined MQTT RETAINED response on MODBUS/RES (ignored)',
      });
      return;
    }

    const busKey = this.busKeyByTopicId.get(topicDeviceId) ?? resolveCanonicalBusKey(topicDeviceId);
    const bus = this.busByDevice.get(busKey);
    const nowMono = performance.now();
    const rttMs = bus?.inFlight ? Math.max(0, Math.round(nowMono - bus.inFlight.sentMonoMs)) : undefined;

    // Some gateways publish single-byte 0xFF when RS485 slave does not respond.
    // Terminate active transaction only when reliably correlated to it.
    if (buf.length === 1 && buf[0] === 0xff) {
      this.metrics.invalidRes += 1;
      const busDevices = this.getBusDevices(busKey);
      const canCorrelateFf = Boolean(
        bus?.inFlight &&
          !bus.inFlight.settled &&
          nowMono <= bus.inFlight.deadlineMonoMs &&
          topicDeviceId === bus.inFlight.topicDeviceId &&
          ((topicSlave > 0 && topicSlave === bus.inFlight.slaveId) ||
            (topicSlave === 0 && busDevices.length <= 1)),
      );
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        rttMs,
        decodedSummary: canCorrelateFf
          ? `Gateway RS485 no-response (0xFF) for Slave ${bus!.inFlight!.slaveId}`
          : 'Uncorrelated gateway 0xFF marker — active transaction preserved',
      });
      if (canCorrelateFf && bus?.inFlight) {
        this.releaseInFlight(
          bus,
          bus.inFlight,
          'timed_out',
          'Gateway RS485 no-response (0xFF)',
          undefined,
          new Error('Gateway RS485 no-response (0xFF)'),
        );
      }
      return;
    }

    const extraction = extractModbusRtuFrames(buf);
    this.metrics.extractedFrames += extraction.frames.length;
    if (
      extraction.classification === 'VALID_MULTI_FRAME_PAYLOAD' ||
      extraction.classification === 'VALID_EXTRACTED_FRAME'
    ) {
      this.metrics.concatenatedPayloads += 1;
    }
    if (extraction.rejectedReason) {
      if (extraction.classification === 'INVALID_CRC' || extraction.rejectedReason.includes('CRC')) {
        this.metrics.crcFailures += 1;
      } else if (extraction.classification === 'TRUNCATED_FRAME' || extraction.rejectedReason.includes('Truncated')) {
        this.metrics.truncatedFrames += 1;
      } else if (extraction.classification === 'INVALID_BYTE_COUNT' || extraction.rejectedReason.includes('byte count')) {
        this.metrics.invalidByteCounts += 1;
      } else if (extraction.classification === 'UNSUPPORTED_FUNCTION' || extraction.rejectedReason.includes('Unsupported')) {
        this.metrics.unsupportedFunctions += 1;
      }
    }

    if (extraction.frames.length === 0) {
      this.metrics.invalidRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `${extraction.classification}: ${extraction.rejectedReason || 'CRC/frame error'} — ignored`,
      });
      return;
    }

    if (extraction.rejectedReason) {
      this.metrics.invalidRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `${extraction.classification} (${extraction.frames.length} valid frame(s), rejected trailing ${extraction.rejectedLength}B: ${extraction.rejectedReason})`,
      });
    }

    for (const frame of extraction.frames) {
      this.processValidatedResponseFrame(
        topic,
        buf,
        frame.length,
        topicDeviceId,
        topicSlave,
        bus,
        frame.decoded,
        nowMono,
        rttMs,
      );
    }
  }

  private recordUnsolicitedResponse(entry: {
    topicDeviceId: string;
    topic: string;
    slaveId: number;
    fc: number;
    byteCount: number;
    registersCount: number;
    hex: string;
    reason: string;
  }) {
    if (this.unsolicitedResponses.length >= 50) {
      this.unsolicitedResponses.shift();
    }
    this.unsolicitedResponses.push({
      id: ++this.logSeq,
      ts: new Date().toISOString(),
      ...entry,
    });
  }

  private tryRecoverLateResponseFromLedger(
    topic: string,
    buf: Buffer,
    topicDeviceId: string,
    topicSlave: number,
    bus: DeviceBusState | undefined,
    decoded: DecodedModbusResponse,
    nowMono: number,
  ): 'recovered' | 'ambiguous' | 'none' {
    if (!bus) return 'none';
    const ledger = this.expiredTxLedgerByBus.get(bus.physicalBusKey) ?? [];
    const matchingEntries = ledger.filter(
      (e) =>
        nowMono <= e.expiresMonoMs &&
        (topicSlave === 0 || topicSlave === e.slaveId) &&
        decoded.slaveId === e.slaveId &&
        decoded.functionCode === e.fc &&
        (e.fc !== 3 || decoded.registers?.length === e.qtyOrVal),
    );
    if (matchingEntries.length === 0) return 'none';

    const distinctStarts = new Set(matchingEntries.map((e) => e.startAddr));
    if (distinctStarts.size > 1) {
      this.metrics.ambiguousLateResponses += 1;
      this.metrics.lateRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `AMBIGUOUS_LATE_RESPONSE: Slave ${decoded.slaveId} FC0${decoded.functionCode} (${distinctStarts.size} candidate ranges, ignored safely)`,
      });
      return 'ambiguous';
    }

    if (decoded.functionCode !== 3 || !decoded.registers) {
      return 'none';
    }

    const entry = matchingEntries[matchingEntries.length - 1];
    const rt = this.deviceStates.get(entry.deviceId);
    if (!rt || !rt.isEnabled || rt.configGeneration !== entry.configGeneration) {
      return 'none';
    }

    // Consume matching entries for this opId so duplicate MQTT deliveries cannot replay
    const idx = ledger.indexOf(entry);
    if (idx >= 0) ledger.splice(idx, 1);

    const nowDoneMs = Date.now();
    rt.totalValidResponses += 1;
    rt.totalLateResponses += 1;
    rt.consecutiveSuccesses += 1;
    rt.consecutiveTimeouts = 0;
    rt.consecutiveFailures = 0;
    rt.backoffMultiplier = 1;
    rt.currentRecoveryIntervalMs = null;
    rt.nextRecoveryAtMs = null;
    rt.lastErrorCode = null;
    rt.lastResponseAtMs = nowDoneMs;
    rt.lastSuccessAtMs = nowDoneMs;
    rt.availability = 'slow';
    this.metrics.lateRes += 1;
    this.metrics.pollsOk += 1;

    this.stateStore.applyReadResponse({
      deviceId: entry.deviceId,
      startAddr: entry.startAddr,
      values: decoded.registers,
      configGeneration: entry.configGeneration,
      observationSeq: this.stateStore.nextObservationSeq(),
    });

    this.pushModbusLog({
      direction: 'IN',
      kind: 'RES',
      topic,
      topicDeviceId,
      hex: this.formatHex(buf),
      decodedSummary: `LATE-RECOVERED RES: Slave ${decoded.slaveId} FC03 @${entry.startAddr} (${decoded.registers.length} regs, CRC OK${bus.inFlight ? `, preserved active Slave ${bus.inFlight.slaveId}` : ''})`,
    });
    return 'recovered';
  }

  private processValidatedResponseFrame(
    topic: string,
    buf: Buffer,
    frameLength: number,
    topicDeviceId: string,
    topicSlave: number,
    bus: DeviceBusState | undefined,
    decoded: DecodedModbusResponse,
    nowMono: number,
    rttMs: number | undefined,
  ) {
    if (!decoded.valid) {
      this.metrics.invalidRes += 1;
      return;
    }

    if (!bus || !bus.inFlight) {
      const recovery = this.tryRecoverLateResponseFromLedger(
        topic,
        buf,
        topicDeviceId,
        topicSlave,
        bus,
        decoded,
        nowMono,
      );
      if (recovery === 'recovered' || recovery === 'ambiguous') {
        return;
      }

      const sig = bus?.lastTimeoutSignature;
      const isLateMatch =
        sig &&
        nowMono <= sig.expiresMonoMs &&
        (topicSlave === 0 || topicSlave === sig.slaveId) &&
        decoded.slaveId === sig.slaveId &&
        decoded.functionCode === sig.fc &&
        (sig.fc !== 3 || decoded.registers?.length === sig.qtyOrVal);
      if (isLateMatch) {
        this.metrics.lateRes += 1;
      } else {
        this.metrics.unmatchedRes += 1;
        this.recordUnsolicitedResponse({
          topicDeviceId,
          topic,
          slaveId: decoded.slaveId,
          fc: decoded.functionCode,
          byteCount: decoded.registers ? decoded.registers.length * 2 : 0,
          registersCount: decoded.registers?.length ?? 0,
          hex: this.formatHex(buf),
          reason: 'No active/recent REQ (polling paused or external traffic)',
        });
      }
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: isLateMatch
          ? `Late RES after timeout: Slave ${decoded.slaveId} FC0${decoded.functionCode} (topicSlave=${topicSlave}, ignored safely)`
          : `Unsolicited RES (no REQ): Slave ${decoded.slaveId} FC0${decoded.functionCode} (topicSlave=${topicSlave})`,
      });
      return;
    }

    const tx = bus.inFlight;
    if (tx.settled || nowMono > tx.deadlineMonoMs) {
      this.metrics.lateRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Expired/late RES for Slave ${decoded.slaveId} FC0${decoded.functionCode} (ignored)`,
      });
      return;
    }

    if (
      topicDeviceId !== tx.topicDeviceId ||
      !matchModbusResponse(topicSlave, decoded, {
        slaveId: tx.slaveId,
        functionCode: tx.fc,
        quantityOrValue: tx.qtyOrVal,
        expectedWriteAddress: tx.wireAddress,
        expectedWriteValue: tx.expectedWriteValue,
      })
    ) {
      if (topicDeviceId === tx.topicDeviceId) {
        const recovery = this.tryRecoverLateResponseFromLedger(
          topic,
          buf,
          topicDeviceId,
          topicSlave,
          bus,
          decoded,
          nowMono,
        );
        if (recovery === 'recovered' || recovery === 'ambiguous') {
          return;
        }
      }

      if (decoded.slaveId !== tx.slaveId) {
        this.metrics.unexpectedSlaveFrames += 1;
      } else if (decoded.functionCode !== tx.fc) {
        this.metrics.unexpectedFunctionFrames += 1;
      }
      this.metrics.unmatchedRes += 1;
      this.recordUnsolicitedResponse({
        topicDeviceId,
        topic,
        slaveId: decoded.slaveId,
        fc: decoded.functionCode,
        byteCount: decoded.registers ? decoded.registers.length * 2 : 0,
        registersCount: decoded.registers?.length ?? 0,
        hex: this.formatHex(buf),
        reason: `No matching recent REQ (active Slave ${tx.slaveId} FC0${tx.fc} preserved)`,
      });
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Mismatched RES (expected Slave ${tx.slaveId} FC0${tx.fc}, got Slave ${decoded.slaveId} FC0${decoded.functionCode} on topicSlave=${topicSlave})`,
      });
      return;
    }

    if (decoded.isException) {
      this.metrics.exceptions += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        rttMs,
        decodedSummary: `Slave ${decoded.slaveId} FC0${decoded.functionCode} EXCEPTION 0x${decoded.exceptionCode?.toString(16)}`,
      });
      this.releaseInFlight(
        bus,
        tx,
        'failed',
        `Modbus exception 0x${decoded.exceptionCode?.toString(16)}`,
        undefined,
        new Error(`Modbus exception 0x${decoded.exceptionCode?.toString(16)}`),
      );
      return;
    }

    if (tx.fc === 3 && frameLength !== tx.expectedFrameLength) {
      this.metrics.invalidRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Unexpected FC03 frame length ${frameLength} (expected ${tx.expectedFrameLength})`,
      });
      return;
    }

    if (tx.inGrace) {
      this.metrics.acceptedLateResponses += 1;
    }
    bus.lastSeenMs = Date.now();
    this.metrics.lastRttMs = rttMs ?? 0;
    this.pushModbusLog({
      direction: 'IN',
      kind: 'RES',
      topic,
      hex: this.formatHex(buf),
      rttMs,
      decodedSummary:
        tx.fc === 3
          ? `${tx.inGrace ? 'ACCEPTED_LATE_RESPONSE: ' : ''}Slave ${decoded.slaveId} FC03 OK (${decoded.registers?.length ?? 0} regs)`
          : `Slave ${decoded.slaveId} FC06 ACK Addr=${tx.startAddr} Val=${decoded.writeValue}`,
    });
    this.releaseInFlight(bus, tx, 'completed', tx.inGrace ? 'accepted_late_response' : 'valid_response', {
      registers: decoded.registers,
      writeValue: decoded.writeValue,
    });
  }

  private getBusDevices(physicalBusKey: string): DeviceRuntimeState[] {
    const out: DeviceRuntimeState[] = [];
    for (const rt of this.deviceStates.values()) {
      if (rt.physicalBusKey === physicalBusKey) {
        out.push(rt);
      }
    }
    return out;
  }

  async syncOwnedDevicesAndPoll() {
    if (!this.client?.connected) return;
    const devices = await this.deviceRepo.find({ where: { deletedAt: IsNull() } });
    const nowMs = Date.now();
    const seenIds = new Set<string>();
    const activeBuses = new Set<DeviceBusState>();

    for (const dev of devices) {
      seenIds.add(dev.id);
      const prev = this.deviceStates.get(dev.id);
      const rt = buildDeviceRuntimeState(prev, dev, nowMs, this.initialJitterMaxMs);
      const rp = this.rangePollByDevice.get(dev.id);
      if (rp) {
        rt.rangePollIntent = {
          active: rp.active && !rp.stoppedByUser && rt.isEnabled,
          startAddress: rp.startAddress,
          count: rp.count,
          intervalMs: rp.intervalMs,
          configGeneration: rp.configGeneration,
          stoppedByUser: rp.stoppedByUser,
        };
      }
      this.deviceStates.set(dev.id, rt);
      this.stateStore.initializeDeviceState(dev, rt.configGeneration);
      const bus = this.getOrCreateBus(rt.physicalBusKey, rt.topicDeviceId);
      if (rt.isEnabled) {
        this.acquireGatewaySubscription(rt.topicDeviceId);
        activeBuses.add(bus);
      }
    }

    // Clean up deleted devices
    for (const existingId of Array.from(this.deviceStates.keys())) {
      if (!seenIds.has(existingId)) {
        this.onDeviceRemoved(existingId);
      }
    }

    // One coordinated wakeup timer per physical bus
    for (const bus of activeBuses) {
      this.scheduleBusWakeup(bus);
    }

    // Safely restore active range-poll intents if device & configGeneration remain valid
    for (const [devId, rp] of Array.from(this.rangePollByDevice.entries())) {
      if (!rp.active || rp.stoppedByUser) continue;
      const rt = this.deviceStates.get(devId);
      if (!rt || !rt.isEnabled || rt.configGeneration !== rp.configGeneration) {
        rp.active = false;
        this.rangePollByDevice.delete(devId);
        continue;
      }
      if (!rp.timer) {
        const dev = devices.find((d) => d.id === devId);
        if (dev) {
          this.launchRangePollCycle(dev, rp);
        }
      }
    }
  }

  onDeviceUpserted(dev: Device) {
    const nowMs = Date.now();
    const prev = this.deviceStates.get(dev.id);
    if (prev && prev.isEnabled && (prev.topicDeviceId !== this.resolveTopicDeviceId(dev) || dev.isEnabled === false || dev.deletedAt)) {
      this.releaseGatewaySubscription(prev.topicDeviceId);
    }
    const rt = buildDeviceRuntimeState(prev, dev, nowMs, this.initialJitterMaxMs);
    if (prev && prev.physicalBusKey !== rt.physicalBusKey) {
      this.cleanupStaleBusMapping(prev.physicalBusKey, prev.topicDeviceId, dev.id);
    }
    // If configGeneration incremented, invalidate any obsolete range poll
    const rp = this.rangePollByDevice.get(dev.id);
    if (rp && (!rt.isEnabled || rp.configGeneration !== rt.configGeneration)) {
      rp.active = false;
      if (rp.timer) clearTimeout(rp.timer);
      rp.timer = null;
      this.rangePollByDevice.delete(dev.id);
      rt.rangePollIntent = null;
    }
    this.deviceStates.set(dev.id, rt);
    this.stateStore.onDeviceConfigUpdated(dev, rt.configGeneration);

    const bus = this.getOrCreateBus(rt.physicalBusKey, rt.topicDeviceId);
    if (rt.isEnabled && (!prev || !prev.isEnabled || prev.topicDeviceId !== rt.topicDeviceId)) {
      this.acquireGatewaySubscription(rt.topicDeviceId);
    }
    if (rt.isEnabled && rt.autoPolling) {
      this.scheduleBusWakeup(bus);
    }
  }

  onDeviceRemoved(deviceId: string) {
    const rp = this.rangePollByDevice.get(deviceId);
    if (rp) {
      rp.active = false;
      if (rp.timer) clearTimeout(rp.timer);
      rp.timer = null;
      this.rangePollByDevice.delete(deviceId);
    }
    const prev = this.deviceStates.get(deviceId);
    this.stateStore.removeDeviceState(deviceId);
    if (prev) {
      const bus = this.busByDevice.get(prev.physicalBusKey);
      if (bus?.verificationReservation?.deviceId === deviceId) {
        bus.verificationReservation = null;
      }
      if (prev.isEnabled) {
        this.releaseGatewaySubscription(prev.topicDeviceId);
      }
      this.deviceStates.delete(deviceId);
      this.cleanupStaleBusMapping(prev.physicalBusKey, prev.topicDeviceId, deviceId);
    }
  }

  private cleanupStaleBusMapping(physicalBusKey: string, oldTopicId: string, movedOrRemovedDeviceId: string) {
    const bus = this.busByDevice.get(physicalBusKey);
    if (bus) {
      if (bus.writeQueue.length > 0) {
        const remaining: QueuedWriteTask[] = [];
        for (const q of bus.writeQueue) {
          if (q.deviceId === movedOrRemovedDeviceId) {
            this.metrics.writesCancelled += 1;
            q.cancel('Device removed or reassigned');
          } else {
            remaining.push(q);
          }
        }
        bus.writeQueue = remaining;
      }
      if (bus.readQueue.length > 0) {
        const remainingReads: QueuedReadTask[] = [];
        for (const r of bus.readQueue) {
          if (r.deviceId === movedOrRemovedDeviceId) {
            if (r.deadlineTimer) clearTimeout(r.deadlineTimer);
            r.cancel('Device removed or reassigned');
          } else {
            remainingReads.push(r);
          }
        }
        bus.readQueue = remainingReads;
      }
      if (
        this.getBusDevices(physicalBusKey).length === 0 &&
        !bus.inFlight &&
        bus.writeQueue.length === 0 &&
        bus.readQueue.length === 0
      ) {
        if (bus.pollTimer) clearTimeout(bus.pollTimer);
        bus.pollTimer = null;
        if (bus.dispatchTimer) clearTimeout(bus.dispatchTimer);
        bus.dispatchTimer = null;
        this.busByDevice.delete(physicalBusKey);
        if (this.busKeyByTopicId.get(oldTopicId) === physicalBusKey) {
          this.busKeyByTopicId.delete(oldTopicId);
        }
        this.metrics.staleMappingCleanups += 1;
      } else {
        this.scheduleBusWakeup(bus);
      }
    }
  }

  private scheduleBusWakeup(bus: DeviceBusState, explicitDelayMs?: number) {
    if (this.shuttingDown || !this.mqttConnected) return;
    if (bus.pollTimer) {
      clearTimeout(bus.pollTimer);
      bus.pollTimer = null;
    }
    const busDevices = this.getBusDevices(bus.physicalBusKey);
    const nowMs = Date.now();
    const delay =
      explicitDelayMs !== undefined
        ? Math.max(0, explicitDelayMs)
        : nextBusWakeupDelayMs(busDevices, nowMs);
    if (delay === null) return;

    bus.pollTimer = setTimeout(() => {
      bus.pollTimer = null;
      this.latencyMetrics.schedulerWakeups += 1;
      void this.runBusPollTick(bus);
    }, delay);
  }

  private async runBusPollTick(bus: DeviceBusState) {
    if (this.shuttingDown || !this.mqttConnected) return;
    if (!this.isGatewaySubscriptionReady(bus.topicDeviceId)) {
      return;
    }
    const guardRemainMs = Math.max(0, Math.ceil(bus.guardUntilMonoMs - performance.now()));
    if (bus.inFlight || bus.writePreparing || guardRemainMs > 0 || this.hasActiveVerificationReservation(bus)) {
      const wait = guardRemainMs > 0 ? guardRemainMs : 25;
      this.scheduleBusWakeup(bus, wait);
      return;
    }
    if (bus.writeQueue.length > 0 && bus.consecutiveWrites < this.maxWriteBurst) {
      this.scheduleDispatch(bus);
      return;
    }
    if (this.globalInFlight >= this.maxGlobalInFlight) {
      this.scheduleBusWakeup(bus, 25);
      return;
    }

    const tokenWaitMs = this.rateLimiter.msUntilNextToken('auto_poll');
    if (tokenWaitMs > 0) {
      this.scheduleBusWakeup(bus, Math.max(10, tokenWaitMs));
      return;
    }

    const nowMs = Date.now();
    const busDevices = this.getBusDevices(bus.physicalBusKey);
    if (busDevices.length === 0 && !bus.inFlight && bus.writeQueue.length === 0) {
      this.cleanupStaleBusMapping(bus.physicalBusKey, bus.topicDeviceId, '');
      return;
    }
    const due = selectNextDueDevice(busDevices, nowMs, bus.lastPolledDeviceId);
    if (!due) {
      this.scheduleBusWakeup(bus);
      return;
    }

    // Avoid reissuing an indistinguishable same-slave FC03 request while an older
    // expired request for that slave still has an active grace window in the ledger.
    const nowMono = performance.now();
    const outstandingSameSlave = (this.expiredTxLedgerByBus.get(bus.physicalBusKey) ?? []).find(
      (e) =>
        nowMono <= e.expiresMonoMs &&
        e.slaveId === due.slaveAddress &&
        e.fc === 3 &&
        e.qtyOrVal === due.registerCount,
    );
    if (outstandingSameSlave) {
      due.nextPollAtMs = Math.max(
        due.nextPollAtMs,
        Date.now() + Math.ceil(outstandingSameSlave.expiresMonoMs - nowMono) + 50,
      );
      this.scheduleBusWakeup(bus);
      return;
    }

    const latest = await this.deviceRepo.findOne({
      where: { id: due.deviceId, deletedAt: IsNull() },
    });
    if (!latest || latest.isEnabled === false || !latest.autoPolling) {
      if (!latest) {
        this.onDeviceRemoved(due.deviceId);
      } else {
        this.onDeviceUpserted(latest);
      }
      this.scheduleBusWakeup(bus);
      return;
    }

    due.pollPending = true;
    due.lastAttemptAtMs = Date.now();
    bus.lastPolledDeviceId = due.deviceId;
    try {
      await this.readRegisters(latest, due.dataAddress, due.registerCount, {
        expectedConfigGeneration: due.configGeneration,
      });

      // Phase 5: Auto-poll explicitly registered custom registers outside primary range
      if (Array.isArray(latest.customRegisterBank) && latest.customRegisterBank.length > 0) {
        const pStart = due.dataAddress;
        const pEnd = due.dataAddress + due.registerCount - 1;
        const outOfRange = latest.customRegisterBank
          .map((c) => Number(c.address))
          .filter((a) => Number.isInteger(a) && a >= 0 && a < 1000 && (a < pStart || a > pEnd))
          .sort((a, b) => a - b);
        const chunks: Array<{ start: number; qty: number }> = [];
        for (const addr of outOfRange) {
          const last = chunks[chunks.length - 1];
          if (last && addr === last.start + last.qty && last.qty < 100) {
            last.qty += 1;
          } else if (!last || addr > last.start + last.qty - 1) {
            chunks.push({ start: addr, qty: 1 });
          }
        }
        for (const ch of chunks) {
          if (this.shuttingDown || !this.mqttConnected) break;
          await this.readRegisters(latest, ch.start, ch.qty, {
            expectedConfigGeneration: due.configGeneration,
          });
        }
      }
    } catch {
      // Timeout/error state already recorded per-device in readRegisters
    } finally {
      due.pollPending = false;
      const wireFloor = Math.ceil(
        computeRs485WireTimeMs(
          8,
          3 + due.registerCount * 2 + 2,
          due.baudrate,
          due.dataBits,
          due.parity,
          due.stopBits,
        ) + 50,
      );
      due.nextPollAtMs = computeNextDueTimeMs(due, Date.now(), wireFloor);
      this.scheduleBusWakeup(bus);
    }
  }

  private buildReqTopic(dev: Device, topicDeviceId: string): string {
    const topicFormat = (
      process.env.MODBUS_TOPIC_FORMAT ||
      (process.env.NODE_ENV === 'test' ? 'parameterized' : 'plain')
    ).toLowerCase();
    if (topicFormat === 'plain') {
      return `${topicDeviceId}/MODBUS/REQ`;
    }
    const slave = Number(dev.slaveAddress) || 1;
    return `${topicDeviceId}/MODBUS/REQ/${slave}/${dev.baudrate || 9600}/${dev.dataBits || 8}/${dev.parity || 0}/${dev.stopBits || 1}`;
  }

  async readRegisters(
    dev: Device,
    startAddr: number,
    qty: number,
    opts?: {
      isVerification?: boolean;
      verificationRequestId?: string;
      expectedConfigGeneration?: number;
      purpose?: PublishPurpose;
      queueIfBusy?: boolean;
      queueTimeoutMs?: number;
    },
  ): Promise<number[]> {
    if (this.shuttingDown || !this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    const readCheck = validateModbusReadBounds(startAddr, qty);
    if (!readCheck.valid) {
      this.metrics.invalidRequestRejections += 1;
      throw new BadRequestException(readCheck.error);
    }
    const slaveId = Number(dev.slaveAddress);
    const slaveCheck = validateModbusSlaveId(slaveId);
    if (!slaveCheck.valid) {
      this.metrics.invalidRequestRejections += 1;
      throw new BadRequestException(slaveCheck.error);
    }
    const topicDeviceId = this.resolveTopicDeviceId(dev);
    const physicalBusKey = this.resolvePhysicalBusKey(dev);
    const bus = this.getOrCreateBus(physicalBusKey, topicDeviceId);
    let rt = this.deviceStates.get(dev.id);
    if (!rt) {
      rt = buildDeviceRuntimeState(undefined, dev, Date.now(), 0);
      this.deviceStates.set(dev.id, rt);
    }
    const configGenAtStart = opts?.expectedConfigGeneration ?? rt.configGeneration;
    const purpose: PublishPurpose = opts?.purpose ?? (opts?.isVerification ? 'write_verification' : 'auto_poll');

    const canQueueManual =
      !opts?.isVerification &&
      purpose !== 'auto_poll' &&
      opts?.queueIfBusy !== false;

    const epochAtStart = this.connectionEpoch;
    const lastWriteAtMs = this.lastWriteAtByDevice.get(dev.id) ?? 0;
    const lastWriteSeq = this.lastWriteSeqByDevice.get(dev.id) ?? 0;

    const enqueueManualRead = (): Promise<number[]> => {
      // Coalesce onto an already-queued compatible manual read on this bus
      for (const existingTask of bus.readQueue) {
        if (
          existingTask.deviceId === dev.id &&
          existingTask.slaveId === slaveId &&
          existingTask.configGeneration === configGenAtStart &&
          existingTask.connectionEpoch === epochAtStart &&
          existingTask.lastWriteSeq === lastWriteSeq &&
          startAddr >= existingTask.startAddr &&
          startAddr + qty <= existingTask.startAddr + existingTask.qty &&
          existingTask.waiters.length < this.maxCoalescedWaiters
        ) {
          this.latencyMetrics.coalescedReads += 1;
          return new Promise<number[]>((resolve, reject) => {
            existingTask.waiters.push({ startAddr, qty, resolve, reject });
          });
        }
      }
      if (bus.readQueue.length >= this.readQueueCap) {
        throw new BadRequestException('RS485 manual read queue full');
      }
      const qTimeout = Math.max(10, opts?.queueTimeoutMs ?? Math.max(this.pollTimeoutMs * 2, 10000));
      const deadlineMs = Date.now() + qTimeout;
      const deadlineMonoMs = performance.now() + qTimeout;
      return new Promise<number[]>((resolve, reject) => {
        const task: QueuedReadTask = {
          requestId: randomUUID(),
          deviceId: dev.id,
          slaveId,
          startAddr,
          qty,
          configGeneration: configGenAtStart,
          connectionEpoch: epochAtStart,
          lastWriteSeq,
          deadlineMs,
          deadlineMonoMs,
          deadlineTimer: null,
          waiters: [{ startAddr, qty, resolve, reject }],
          cancel: (reason: string) => {
            if (task.deadlineTimer) {
              clearTimeout(task.deadlineTimer);
              task.deadlineTimer = null;
            }
            const err = new BadRequestException(reason);
            while (task.waiters.length > 0) {
              task.waiters.shift()!.reject(err);
            }
          },
          run: async () => {
            if (performance.now() > task.deadlineMonoMs) {
              task.cancel('Manual read queue deadline expired');
              return;
            }
            try {
              const res = await this.readRegisters(dev, startAddr, qty, {
                ...opts,
                purpose: purpose === 'auto_poll' ? 'manual_read' : purpose,
                queueIfBusy: false,
              });
              while (task.waiters.length > 0) {
                const w = task.waiters.shift()!;
                const offset = w.startAddr - task.startAddr;
                w.resolve(res.slice(offset, offset + w.qty));
              }
            } catch (e: any) {
              const err = e instanceof Error ? e : new Error(String(e));
              while (task.waiters.length > 0) {
                task.waiters.shift()!.reject(err);
              }
            }
          },
        };
        task.deadlineTimer = setTimeout(() => {
          const idx = bus.readQueue.indexOf(task);
          if (idx >= 0) {
            bus.readQueue.splice(idx, 1);
            task.cancel('Manual read queue deadline expired');
          }
        }, qTimeout);
        task.deadlineTimer.unref?.();
        bus.readQueue.push(task);
        this.scheduleDispatch(bus);
      });
    };

    if (this.hasActiveVerificationReservation(bus, opts?.verificationRequestId)) {
      if (canQueueManual) {
        return enqueueManualRead();
      }
      throw new BadRequestException('RS485 bus reserved for pending write verification');
    }

    const guardWaitMs = Math.max(0, Math.ceil(bus.guardUntilMonoMs - performance.now()));
    if (guardWaitMs > 0) {
      if (opts?.isVerification) {
        await new Promise((r) => setTimeout(r, guardWaitMs));
      } else if (canQueueManual) {
        return enqueueManualRead();
      } else {
        throw new BadRequestException('RS485 bus in post-timeout recovery guard');
      }
    }
    const sameSlaveKey = `${slaveId}:3:${qty}`;
    const sameSlaveEntry = bus.recentSlaveTimeouts.get(sameSlaveKey);
    const sameSlaveQuarantineUntilMono =
      sameSlaveEntry && sameSlaveEntry.startAddr !== startAddr ? sameSlaveEntry.expiresMonoMs : 0;
    const quarantineWaitMs = Math.max(0, Math.ceil(sameSlaveQuarantineUntilMono - performance.now()));
    if (quarantineWaitMs > 0) {
      if (opts?.isVerification || canQueueManual || purpose === 'manual_read') {
        await new Promise((r) => setTimeout(r, quarantineWaitMs));
      } else {
        throw new BadRequestException('Same-slave late-response quarantine active');
      }
      bus.recentSlaveTimeouts.delete(sameSlaveKey);
    }

    if (bus.writePreparing) {
      if (canQueueManual) {
        return enqueueManualRead();
      }
      throw new BadRequestException('RS485 bus busy (write preparing)');
    }
    if (bus.inFlight) {
      if (
        canCoalescePendingRead(bus.inFlight, {
          deviceId: dev.id,
          physicalBusKey,
          slaveAddress: slaveId,
          startAddr,
          qty,
          configGeneration: configGenAtStart,
          connectionEpoch: epochAtStart,
          createdAtMs: Date.now(),
          lastWriteAtMs,
          lastWriteSeq,
        })
      ) {
        if (!bus.inFlight.coalescedWaiters) {
          bus.inFlight.coalescedWaiters = [];
        }
        if (bus.inFlight.coalescedWaiters.length < this.maxCoalescedWaiters) {
          this.latencyMetrics.coalescedReads += 1;
          return new Promise<number[]>((resolve, reject) => {
            bus.inFlight!.coalescedWaiters!.push({ startAddr, qty, resolve, reject });
          });
        }
      }
      if (canQueueManual) {
        return enqueueManualRead();
      }
      this.metrics.pollsSkippedInflight += 1;
      throw new BadRequestException('RS485 bus busy (in-flight request)');
    }
    if (!opts?.isVerification && bus.writeQueue.length > 0 && bus.consecutiveWrites < this.maxWriteBurst) {
      this.scheduleDispatch(bus);
      if (canQueueManual) {
        return enqueueManualRead();
      }
      throw new BadRequestException('RS485 bus yielded to pending write');
    }
    if (this.globalInFlight >= this.maxGlobalInFlight) {
      if (canQueueManual) {
        return enqueueManualRead();
      }
      throw new BadRequestException('Global max in-flight concurrency reached');
    }
    bus.consecutiveWrites = 0;

    const wireStart = toModbusWireAddress(startAddr, this.wireMode);
    const frame = buildModbusRtuReadBytes(slaveId, 3, wireStart, qty);
    const topic = this.buildReqTopic(dev, topicDeviceId);
    this.recordEcho(topic, frame);

    const effectiveTiming = resolveEffectiveDeviceTiming(dev, null, {
      pollResponseTimeoutMs: this.pollTimeoutMs,
      lateResponseGraceMs: this.lateResponseGraceMs,
      manualReadTimeoutMs: this.pollTimeoutMs,
      writeAckTimeoutMs: this.writeTimeoutMs,
      writeVerificationTimeoutMs: this.pollTimeoutMs,
    });
    const softMs = opts?.isVerification
      ? effectiveTiming.writeVerificationTimeoutMs
      : purpose === 'manual_read'
        ? effectiveTiming.manualReadTimeoutMs
        : effectiveTiming.pollResponseTimeoutMs;
    const graceMs = opts?.isVerification ? 0 : effectiveTiming.lateResponseGraceMs;
    const hardMs = softMs + graceMs;

    let wasGrace = false;
    const createdAtMs = Date.now();
    const monoStart = performance.now();
    const regs = await new Promise<number[]>((resolve, reject) => {
      const tx: PendingTx = {
        requestId: randomUUID(),
        txSeq: ++this.txSeqCounter,
        deviceId: dev.id,
        topicDeviceId,
        physicalBusKey,
        configGeneration: configGenAtStart,
        connectionEpoch: epochAtStart,
        fc: 3,
        slaveId,
        startAddr,
        qtyOrVal: qty,
        expectedDataByteCount: qty * 2,
        expectedFrameLength: 5 + qty * 2,
        createdAtMs,
        sentAtMs: createdAtMs,
        sentMonoMs: monoStart,
        deadlineMs: createdAtMs + hardMs,
        deadlineMonoMs: monoStart + hardMs,
        softDeadlineMonoMs: monoStart + softMs,
        hardDeadlineMonoMs: monoStart + hardMs,
        effectiveTiming,
        inGrace: false,
        graceTimer: null,
        state: 'publishing',
        timer: null,
        settled: false,
        resolve: ({ registers }) => {
          wasGrace = Boolean(tx.inGrace);
          resolve(registers || []);
        },
        reject,
      };

      const rtAtDispatch = this.deviceStates.get(dev.id);
      if (rtAtDispatch) {
        rtAtDispatch.totalRequests += 1;
        rtAtDispatch.lastAttemptAtMs = createdAtMs;
      }

      const onHardTimeout = () => {
        if (bus.inFlight !== tx || tx.settled) return;
        const curRt = this.deviceStates.get(dev.id);
        if (curRt && curRt.configGeneration === tx.configGeneration) {
          curRt.totalHardTimeouts += 1;
          curRt.consecutiveTimeouts += 1;
          curRt.consecutiveFailures += 1;
          curRt.consecutiveSuccesses = 0;
          curRt.lastErrorCode = 'HARD_TIMEOUT';
          const failThresh = tx.effectiveTiming?.offlineFailureThreshold ?? 3;
          if (curRt.consecutiveTimeouts >= failThresh) {
            const baseRec = tx.effectiveTiming?.offlineRecoveryIntervalMs ?? 15000;
            const mult = tx.effectiveTiming?.offlineRecoveryBackoffMultiplier ?? 2;
            const maxRec = tx.effectiveTiming?.maxOfflineRecoveryIntervalMs ?? 120000;
            const exp = Math.max(0, curRt.consecutiveTimeouts - failThresh);
            const recMs = Math.min(maxRec, Math.round(baseRec * Math.pow(mult, Math.min(6, exp))));
            curRt.currentRecoveryIntervalMs = recMs;
            curRt.nextRecoveryAtMs = Date.now() + recMs;
            curRt.backoffMultiplier = Math.min(8, curRt.backoffMultiplier * 2);
            curRt.availability = 'offline';
            this.stateStore.updateDeviceAvailability(dev.id, 'offline');
          } else {
            curRt.availability = 'degraded';
            this.stateStore.updateDeviceAvailability(dev.id, 'slow');
          }
        }
        this.metrics.hardTimeouts += 1;
        this.metrics.pollsTimeout += 1;
        this.releaseInFlight(
          bus,
          tx,
          'timed_out',
          `FC03 timed out after ${hardMs}ms (soft=${softMs}ms, grace=${graceMs}ms)`,
          undefined,
          new Error(`FC03 timed out after ${hardMs}ms`),
        );
      };

      if (graceMs > 0) {
        tx.timer = setTimeout(() => {
          if (bus.inFlight !== tx || tx.settled) return;
          tx.state = 'waiting_for_late_response';
          tx.inGrace = true;
          this.metrics.softTimeouts += 1;
          tx.graceTimer = setTimeout(onHardTimeout, graceMs);
        }, softMs);
      } else {
        tx.timer = setTimeout(onHardTimeout, softMs);
      }

      this.setBusInFlight(bus, tx);

      this.pushModbusLog({
        direction: 'OUT',
        kind: 'REQ',
        topic,
        hex: this.formatHex(frame),
        decodedSummary: `Slave ${slaveId} • FC03 Read Start=${startAddr} (wire ${wireStart}) Qty=${qty}`,
      });
      this.publishControlled(
        purpose,
        topic,
        frame,
        { qos: 0, retain: false, expectedEpoch: epochAtStart },
        (err) => {
          if (err) {
            this.releaseInFlight(bus, tx, 'failed', 'MQTT publish failed', undefined, err);
          } else if (!tx.settled && bus.inFlight === tx) {
            tx.state = 'awaiting_response';
          }
        },
      );
    });

    const latestRt = this.deviceStates.get(dev.id);
    if (!latestRt || latestRt.configGeneration !== configGenAtStart || this.connectionEpoch !== epochAtStart) {
      // Configuration changed or connection recycled while in-flight: discard obsolete data update
      return regs;
    }

    const nowDoneMs = Date.now();
    const rttSampleMs = Math.max(0, nowDoneMs - createdAtMs);
    latestRt.totalValidResponses += 1;
    if (wasGrace) latestRt.totalLateResponses += 1;
    latestRt.consecutiveSuccesses += 1;
    latestRt.consecutiveTimeouts = 0;
    latestRt.consecutiveFailures = 0;
    latestRt.backoffMultiplier = 1;
    latestRt.currentRecoveryIntervalMs = null;
    latestRt.nextRecoveryAtMs = null;
    latestRt.lastErrorCode = null;
    latestRt.lastResponseAtMs = nowDoneMs;
    latestRt.lastSuccessAtMs = nowDoneMs;
    latestRt.lastLatencyMs = rttSampleMs;
    recordDeviceRttSample(latestRt, rttSampleMs);
    latestRt.averageRttMs =
      latestRt.averageRttMs === null
        ? rttSampleMs
        : Math.round(latestRt.averageRttMs * 0.7 + rttSampleMs * 0.3);
    const recovThresh = latestRt.effectiveTiming?.recoverySuccessThreshold ?? 1;
    if (latestRt.availability === 'offline' && latestRt.consecutiveSuccesses < recovThresh) {
      latestRt.availability = 'recovering';
    } else {
      latestRt.availability = wasGrace ? 'slow' : 'online';
    }
    this.metrics.pollsOk += 1;
    this.latencyMetrics.fc03.record(performance.now() - monoStart);

    const latestWriteSeqNow = this.lastWriteSeqByDevice.get(dev.id) ?? 0;
    if (!opts?.isVerification && latestWriteSeqNow > lastWriteSeq) {
      // Do not allow an older pre-write FC03 read to overwrite a newer verified hardware write
      return regs;
    }

    // Atomically merge only [startAddr..startAddr+qty-1] into authoritative DeviceStateStore
    const mergeStart = performance.now();
    this.stateStore.initializeDeviceState(dev, configGenAtStart);
    this.stateStore.applyReadResponse({
      deviceId: dev.id,
      startAddr,
      values: regs,
      configGeneration: configGenAtStart,
      observationSeq: this.stateStore.nextObservationSeq(),
    });
    this.latencyMetrics.stateMerge.record(performance.now() - mergeStart);
    return regs;
  }

  getRangePollingStatus(deviceId: string) {
    const st = this.rangePollByDevice.get(deviceId);
    if (!st) {
      return {
        active: false,
        deviceId,
        startAddress: 0,
        count: 0,
        intervalMs: 2000,
        chunkSize: 100,
        totalChunks: 0,
        currentChunkIndex: 0,
        lastRunAt: null,
        lastError: null,
      };
    }
    return {
      active: st.active,
      deviceId: st.deviceId,
      startAddress: st.startAddress,
      count: st.count,
      intervalMs: st.intervalMs,
      chunkSize: st.chunkSize,
      totalChunks: st.totalChunks,
      currentChunkIndex: st.currentChunkIndex,
      lastRunAt: st.lastRunAt,
      lastError: st.lastError,
    };
  }

  async startRangePolling(
    dev: Device,
    startAddress = 0,
    count = 100,
    intervalMs = 2000,
  ) {
    if (!this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    const start = Math.min(999, Math.max(0, Math.trunc(Number(startAddress) || 0)));
    const maxCount = 1000 - start;
    const totalCount = Math.min(maxCount, Math.max(1, Math.trunc(Number(count) || 100)));
    const loopMs = Math.min(60000, Math.max(500, Math.trunc(Number(intervalMs) || 2000)));
    const chunkSize = 100;
    const totalChunks = Math.ceil(totalCount / chunkSize);

    const prev = this.rangePollByDevice.get(dev.id);
    if (prev) {
      prev.active = false;
      if (prev.timer) clearTimeout(prev.timer);
      prev.timer = null;
    }

    const topicDeviceId = this.resolveTopicDeviceId(dev);
    const physicalBusKey = this.resolvePhysicalBusKey(dev);
    this.acquireGatewaySubscription(topicDeviceId);
    const bus = this.getOrCreateBus(physicalBusKey, topicDeviceId);
    let rt = this.deviceStates.get(dev.id);
    if (!rt) {
      rt = buildDeviceRuntimeState(undefined, dev, Date.now(), 0);
      this.deviceStates.set(dev.id, rt);
    }

    const state: RangePollState = {
      active: true,
      stoppedByUser: false,
      deviceId: dev.id,
      configGeneration: rt.configGeneration,
      startAddress: start,
      count: totalCount,
      intervalMs: loopMs,
      chunkSize,
      totalChunks,
      currentChunkIndex: 0,
      timer: null,
      lastRunAt: null,
      lastError: null,
    };
    this.rangePollByDevice.set(dev.id, state);
    rt.rangePollIntent = {
      active: true,
      startAddress: start,
      count: totalCount,
      intervalMs: loopMs,
      configGeneration: rt.configGeneration,
      stoppedByUser: false,
    };

    this.launchRangePollCycle(dev, state);
    return this.getRangePollingStatus(dev.id);
  }

  private launchRangePollCycle(dev: Device, state: RangePollState) {
    const physicalBusKey = this.resolvePhysicalBusKey(dev);
    const bus = this.getOrCreateBus(physicalBusKey, this.resolveTopicDeviceId(dev));
    const chunkSize = state.chunkSize;

    const runCycle = async () => {
      if (!state.active || state.stoppedByUser || !this.mqttConnected || this.shuttingDown) {
        state.timer = null;
        return;
      }
      const latest = await this.deviceRepo.findOne({
        where: { id: dev.id, deletedAt: IsNull() },
      });
      const rt = this.deviceStates.get(dev.id);
      if (!latest || latest.isEnabled === false || (rt && rt.configGeneration !== state.configGeneration)) {
        state.active = false;
        state.timer = null;
        this.rangePollByDevice.delete(dev.id);
        return;
      }

      for (let i = 0; i < state.totalChunks; i++) {
        if (!state.active || state.stoppedByUser || !this.mqttConnected || this.shuttingDown) {
          state.timer = null;
          return;
        }
        state.currentChunkIndex = i;

        for (let w = 0; w < 25; w++) {
          if (!state.active || state.stoppedByUser || !this.mqttConnected || this.shuttingDown) {
            state.timer = null;
            return;
          }
          if (!bus.inFlight && bus.writeQueue.length === 0) break;
          await new Promise((r) => setTimeout(r, 120));
        }

        const chunkStart = state.startAddress + i * chunkSize;
        const chunkQty = Math.min(chunkSize, state.count - i * chunkSize);
        const freshDev =
          (await this.deviceRepo.findOne({
            where: { id: dev.id, deletedAt: IsNull() },
          })) || latest;
        try {
          await this.readRegisters(freshDev, chunkStart, chunkQty, {
            expectedConfigGeneration: state.configGeneration,
          });
          state.lastRunAt = new Date().toISOString();
          state.lastError = null;
        } catch (err) {
          state.lastRunAt = new Date().toISOString();
          state.lastError = err instanceof Error ? err.message : String(err);
        }

        if (i < state.totalChunks - 1 && state.active && !state.stoppedByUser) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }

      if (state.active && !state.stoppedByUser && this.mqttConnected && !this.shuttingDown) {
        state.timer = setTimeout(runCycle, state.intervalMs);
      } else {
        state.timer = null;
      }
    };

    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(runCycle, 50);
  }

  async stopRangePolling(dev: Device) {
    const prev = this.rangePollByDevice.get(dev.id);
    if (prev) {
      prev.active = false;
      prev.stoppedByUser = true;
      if (prev.timer) clearTimeout(prev.timer);
      prev.timer = null;
      this.rangePollByDevice.delete(dev.id);
    }
    const rt = this.deviceStates.get(dev.id);
    if (rt) {
      rt.rangePollIntent = null;
      rt.nextPollAtMs = Date.now();
    }
    const tid = this.resolveTopicDeviceId(dev);
    const bus = this.getOrCreateBus(this.resolvePhysicalBusKey(dev), tid);
    if (this.mqttConnected && dev.autoPolling && dev.isEnabled !== false) {
      this.scheduleBusWakeup(bus, 0);
    }
    return {
      active: false,
      deviceId: dev.id,
      restoredDefaultPolling: Boolean(dev.autoPolling),
    };
  }

  async writeRegister(
    dev: Device,
    address: number,
    value: number,
    _verifyReadBack = true,
    authContext?: WriteAuthorizationContext,
  ): Promise<HardwareWriteResult> {
    const hasCallback = typeof authContext?.authorizeBeforeDispatch === 'function';
    const hasInternalReason =
      typeof authContext?.internalSystemReason === 'string' &&
      TRUSTED_INTERNAL_WRITE_REASONS.has(authContext.internalSystemReason as TrustedInternalWriteReason);
    if (!hasCallback && !hasInternalReason) {
      this.metrics.writesRejected += 1;
      throw new ForbiddenException('Explicit command authorization context is required');
    }
    const opts = authContext;
    if (this.shuttingDown || !this.client?.connected) {
      this.metrics.writesRejected += 1;
      throw new BadRequestException('MQTT broker is not connected');
    }
    if (dev.deletedAt || dev.isEnabled === false) {
      this.metrics.writesRejected += 1;
      throw new BadRequestException('Device is disabled or deleted');
    }
    const writeCheck = validateModbusWriteBounds(address, value);
    if (!writeCheck.valid) {
      this.metrics.writesRejected += 1;
      this.metrics.invalidRequestRejections += 1;
      throw new BadRequestException(writeCheck.error);
    }
    const slaveCheck = validateModbusSlaveId(Number(dev.slaveAddress));
    if (!slaveCheck.valid) {
      this.metrics.writesRejected += 1;
      this.metrics.invalidRequestRejections += 1;
      throw new BadRequestException(slaveCheck.error);
    }
    const topicDeviceId = this.resolveTopicDeviceId(dev);
    const physicalBusKey = this.resolvePhysicalBusKey(dev);
    const bus = this.getOrCreateBus(physicalBusKey, topicDeviceId);
    let rt = this.deviceStates.get(dev.id);
    if (!rt) {
      rt = buildDeviceRuntimeState(undefined, dev, Date.now(), 0);
      this.deviceStates.set(dev.id, rt);
    }
    const configGenAtQueue = rt.configGeneration;
    const slaveIdNum = Number(dev.slaveAddress) || 1;
    const existingSnap = this.stateStore.getDeviceSnapshot(dev.id);
    const prevConfirmed =
      opts?.previousConfirmedValue ??
      (existingSnap &&
        (existingSnap.validity?.[address] === 'observed' || existingSnap.validity?.[address] === 'persisted')
        ? existingSnap.registers[address]
        : null);

    if (
      opts?.expectedStateRevision !== undefined &&
      opts?.expectedStateRevision !== null &&
      existingSnap &&
      existingSnap.stateRevision !== opts.expectedStateRevision
    ) {
      this.metrics.writesRejected += 1;
      throw new BadRequestException(
        `Stale state revision (expected ${opts.expectedStateRevision}, current ${existingSnap.stateRevision})`,
      );
    }

    const { record: cmd, deduplicated } = this.writeCommands.createCommand({
      userId: opts?.userId ?? null,
      username: opts?.username ?? null,
      deviceId: dev.id,
      gatewayId: topicDeviceId,
      busId: physicalBusKey,
      slaveId: slaveIdNum,
      registerAddress: address,
      fc: 6,
      configGeneration: configGenAtQueue,
      requestedValue: value,
      previousConfirmedValue: prevConfirmed,
      expectedStateRevision: opts?.expectedStateRevision ?? null,
      idempotencyKey: opts?.idempotencyKey ?? null,
      queueTimeoutMs: opts?.queueTimeoutMs ?? Math.max(this.writeTimeoutMs * 2, 5000),
      overallTimeoutMs: opts?.overallTimeoutMs ?? Math.max(this.writeTimeoutMs * 3, 15000),
    });

    if (deduplicated && cmd.state === 'VERIFIED_SUCCESS') {
      return {
        status: 'verified',
        value,
        requestedValue: value,
        observedValue: cmd.actualObservedValue,
        acknowledged: true,
        verified: true,
        executionUncertain: false,
        failureReason: null,
        persistenceStatus: cmd.persistenceStatus === 'failed' ? 'error' : 'persisted',
        deviceId: dev.id,
        registerAddress: address,
        transactionId: cmd.commandId,
        commandId: cmd.commandId,
        commandState: cmd.state,
        commandRecord: cmd,
      };
    }

    this.writeCommands.transition(cmd.commandId, 'VALIDATED');
    if (bus.writeQueue.length >= this.writeQueueCap) {
      this.metrics.writesRejected += 1;
      this.writeCommands.transition(cmd.commandId, 'QUEUE_FULL', 'Per-device write queue full', {
        failureReason: 'Per-device write queue full (overload protection)',
      });
      throw new BadRequestException('Per-device write queue full (overload protection)');
    }
    this.writeCommands.transition(cmd.commandId, 'QUEUED');

    const epochAtQueue = this.connectionEpoch;
    const requestId = cmd.commandId;
    const writeAckTimeoutMs = Math.max(50, opts?.writeAckTimeoutMs ?? this.writeTimeoutMs);

    return new Promise((resolve, reject) => {
      let settled = false;
      const finishResolve = (res: HardwareWriteResult) => {
        if (settled) return;
        settled = true;
        const latestCmd = this.writeCommands.getCommand(cmd.commandId);
        resolve({
          ...res,
          commandId: cmd.commandId,
          commandState: latestCmd?.state,
          commandRecord: latestCmd,
        });
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const task: QueuedWriteTask = {
        requestId,
        deviceId: dev.id,
        connectionEpoch: epochAtQueue,
        cancel: (reason: string) => {
          this.writeCommands.transition(cmd.commandId, 'CANCELLED', reason, {
            failureReason: reason,
          });
          finishReject(new Error(reason));
        },
        run: async () => {
          if (this.writeCommands.isExpired(cmd.commandId)) {
            this.metrics.writesCancelled += 1;
            this.writeCommands.transition(cmd.commandId, 'COMMAND_EXPIRED', 'Command deadline expired before dispatch', {
              failureReason: 'Command deadline expired before dispatch',
            });
            finishReject(new Error('Write cancelled before dispatch: command expired'));
            return;
          }
          if (performance.now() > cmd.queueDeadlineMs) {
            this.metrics.writesCancelled += 1;
            this.writeCommands.transition(cmd.commandId, 'QUEUE_TIMEOUT', 'Queue wait deadline expired before dispatch', {
              failureReason: 'Queue wait deadline expired before dispatch',
            });
            finishReject(new Error('Write cancelled before dispatch: queue timeout'));
            return;
          }
          const latestRt = this.deviceStates.get(dev.id);
          if (
            this.shuttingDown ||
            !this.client?.connected ||
            epochAtQueue !== this.connectionEpoch ||
            !latestRt ||
            !latestRt.isEnabled ||
            latestRt.configGeneration !== configGenAtQueue
          ) {
            this.metrics.writesCancelled += 1;
            this.writeCommands.transition(cmd.commandId, 'CANCELLED', 'Disconnected, disabled, or reconfigured', {
              failureReason: 'Write cancelled before dispatch (disconnected, disabled, or reconfigured)',
            });
            finishReject(new Error('Write cancelled before dispatch (disconnected, disabled, or reconfigured)'));
            return;
          }
          bus.writePreparing = true;
          try {
          if (opts?.authorizeBeforeDispatch) {
            let authorized = false;
            try {
              authorized = Boolean(await opts.authorizeBeforeDispatch());
            } catch {
              authorized = false;
            }
            if (!authorized) {
              this.metrics.writesCancelled += 1;
              this.writeCommands.transition(cmd.commandId, 'ACCESS_DENIED', 'Authorization revoked before dispatch', {
                failureReason: 'Write cancelled before dispatch: authorization revoked',
              });
              finishReject(new Error('Write cancelled before dispatch: authorization revoked'));
              return;
            }
            // Revalidate epoch and configGeneration after asynchronous authorization lookup
            const postAuthRt = this.deviceStates.get(dev.id);
            if (
              this.shuttingDown ||
              !this.client?.connected ||
              epochAtQueue !== this.connectionEpoch ||
              !postAuthRt ||
              !postAuthRt.isEnabled ||
              postAuthRt.configGeneration !== configGenAtQueue
            ) {
              this.metrics.writesCancelled += 1;
              this.writeCommands.transition(cmd.commandId, 'CANCELLED', 'Epoch or config changed after authz', {
                failureReason: 'Write cancelled after authorization check (epoch or config changed)',
              });
              finishReject(new Error('Write cancelled after authorization check (epoch or config changed)'));
              return;
            }
          }
          const durableOk = await this.writeCommands.ensurePreDispatchPersisted(cmd.commandId);
          if (!durableOk) {
            this.metrics.writesCancelled += 1;
            this.writeCommands.transition(cmd.commandId, 'CANCELLED', 'Command audit durability failed before dispatch', {
              failureReason: 'Write cancelled before dispatch: audit durability unavailable',
            });
            finishReject(new Error('Write cancelled before dispatch: audit durability unavailable'));
            return;
          }
          } finally {
            bus.writePreparing = false;
          }
          const slaveId = Number(dev.slaveAddress) || 1;
          const wireAddr = toModbusWireAddress(address, this.wireMode);
          const frame = buildModbusRtuWriteSingleBytes(slaveId, wireAddr, value);
          const topic = this.buildReqTopic(dev, topicDeviceId);
          this.recordEcho(topic, frame);

          const createdAtMs = Date.now();
          const writeMonoStart = performance.now();
          this.lastWriteAtByDevice.set(dev.id, createdAtMs);
          this.lastWriteSeqByDevice.set(dev.id, ++this.txSeqCounter);
          this.writeCommands.transition(cmd.commandId, 'DISPATCHED');
          const ackOutcome = await new Promise<'acked' | 'timed_out' | 'transport_error' | 'aborted' | 'exception'>((resOutcome) => {
            const tx: PendingTx = {
              requestId,
              txSeq: this.txSeqCounter,
              deviceId: dev.id,
              topicDeviceId,
              physicalBusKey,
              configGeneration: configGenAtQueue,
              connectionEpoch: epochAtQueue,
              fc: 6,
              slaveId,
              startAddr: address,
              qtyOrVal: value,
              expectedFrameLength: 8,
              wireAddress: wireAddr,
              expectedWriteValue: value,
              createdAtMs,
              sentAtMs: createdAtMs,
              sentMonoMs: writeMonoStart,
              deadlineMs: createdAtMs + writeAckTimeoutMs,
              deadlineMonoMs: writeMonoStart + writeAckTimeoutMs,
              reserveVerification: {
                requestId,
                deviceId: dev.id,
                durationMs:
                  this.postTimeoutGuardMs +
                  Math.max(writeAckTimeoutMs, this.pollTimeoutMs) +
                  2000,
              },
              state: 'publishing',
              timer: null,
              settled: false,
              resolve: () => resOutcome('acked'),
              reject: (err) => {
                if (err?.message?.includes('MQTT publish error')) {
                  resOutcome('transport_error');
                } else if (err?.message?.includes('Modbus exception')) {
                  resOutcome('exception');
                } else if (err?.message?.includes('MQTT disconnected') || err?.message?.includes('shutdown')) {
                  resOutcome('aborted');
                } else {
                  resOutcome('timed_out');
                }
              },
            };

            tx.timer = setTimeout(() => {
              this.releaseInFlight(
                bus,
                tx,
                'timed_out',
                `FC06 timed out after ${writeAckTimeoutMs}ms`,
                undefined,
                new Error('FC06 write timeout'),
              );
            }, writeAckTimeoutMs);

            this.setBusInFlight(bus, tx);

            this.pushModbusLog({
              direction: 'OUT',
              kind: 'REQ',
              topic,
              hex: this.formatHex(frame),
              decodedSummary: `Slave ${slaveId} • FC06 Write Addr=${address} (wire ${wireAddr}) Val=${value}`,
            });
            // Route through centralized publishControlled gateway (QoS 0 + rate limit + epoch guard)
            this.publishControlled(
              'register_write',
              topic,
              frame,
              { qos: 0, retain: false, expectedEpoch: epochAtQueue },
              (err) => {
                if (err) {
                  this.releaseInFlight(bus, tx, 'uncertain', 'MQTT publish error', undefined, err);
                } else if (!tx.settled && bus.inFlight === tx) {
                  tx.state = 'awaiting_response';
                  this.writeCommands.transition(cmd.commandId, 'WAITING_FOR_ACK');
                }
              },
            );
          });

          this.stateStore.initializeDeviceState(dev, configGenAtQueue);
          const snapPersistence = () => {
            const snap = this.stateStore.getDeviceSnapshot(dev.id);
            if (!snap) return 'clean' as const;
            if (snap.persistenceError) return 'error' as const;
            if (snap.persistencePending) return 'pending' as const;
            return 'persisted' as const;
          };

          if (ackOutcome === 'exception') {
            this.metrics.writesRejected += 1;
            this.writeCommands.transition(cmd.commandId, 'DEVICE_REJECTED', 'Modbus exception on FC06 write', {
              stateUncertainty: false,
              failureReason: 'Device rejected FC06 write with Modbus exception',
            });
            finishResolve({
              status: 'rejected',
              value,
              requestedValue: value,
              observedValue: null,
              acknowledged: false,
              verified: false,
              executionUncertain: false,
              failureReason: 'Device rejected FC06 write with Modbus exception',
              persistenceStatus: snapPersistence(),
              deviceId: dev.id,
              registerAddress: address,
              transactionId: requestId,
            });
            return;
          }

          // Case H: Disconnect or transport failure during FC06
          if (ackOutcome === 'transport_error' || ackOutcome === 'aborted') {
            this.metrics.writesUncertain += 1;
            this.writeCommands.transition(
              cmd.commandId,
              ackOutcome === 'transport_error' ? 'PUBLISH_FAILED' : 'COMMUNICATION_LOST',
              ackOutcome === 'transport_error' ? 'MQTT publish error' : 'Disconnected after publish',
              {
                stateUncertainty: true,
                failureReason: ackOutcome === 'transport_error' ? 'MQTT publish error' : 'Disconnected after publish',
              },
            );
            this.stateStore.applyWriteOutcome({
              deviceId: dev.id,
              address,
              verified: false,
              configGeneration: configGenAtQueue,
              observationSeq: this.stateStore.nextObservationSeq(),
            });
            finishResolve({
              status: ackOutcome === 'transport_error' ? 'transport_error' : 'unknown',
              value,
              requestedValue: value,
              observedValue: null,
              acknowledged: false,
              verified: false,
              executionUncertain: true,
              failureReason: ackOutcome === 'transport_error' ? 'MQTT publish error' : 'Disconnected after publish',
              persistenceStatus: snapPersistence(),
              deviceId: dev.id,
              registerAddress: address,
              transactionId: requestId,
            });
            return;
          }

          if (ackOutcome === 'acked') {
            this.metrics.writesAcked += 1;
            this.latencyMetrics.fc06Ack.record(performance.now() - writeMonoStart);
            this.writeCommands.transition(cmd.commandId, 'ACKNOWLEDGED');
          }

          // Mandatory FC03 read-back verification preserved across all write paths
          this.writeCommands.transition(cmd.commandId, 'VERIFYING');
          const settleMs = Number(
            process.env.WRITE_VERIFY_SETTLE_MS ?? (process.env.NODE_ENV === 'test' ? 0 : 250),
          );
          if (ackOutcome === 'acked' && Number.isFinite(settleMs) && settleMs > 0) {
            await new Promise<void>((r) => setTimeout(r, settleMs));
          }
          let observedValue: number | null = null;
          let readErr: string | null = null;
          try {
            const read = await this.readRegisters(dev, address, 1, {
              isVerification: true,
              verificationRequestId: requestId,
              expectedConfigGeneration: configGenAtQueue,
            });
            observedValue = read[0];
          } catch (err: any) {
            readErr = err?.message || 'FC03 verification failed';
          } finally {
            if (bus.verificationReservation?.requestId === requestId) {
              bus.verificationReservation = null;
              this.scheduleDispatch(bus);
              this.scheduleBusWakeup(bus);
            }
          }

          if (ackOutcome === 'acked') {
            if (observedValue === value) {
              // Case A: Valid FC06 ACK + matching FC03
              this.metrics.writesOk += 1;
              this.latencyMetrics.fc06Verified.record(performance.now() - writeMonoStart);
              const latestSnap = this.stateStore.getDeviceSnapshot(dev.id);
              this.writeCommands.transition(cmd.commandId, 'VERIFIED_SUCCESS', 'FC03 read-back matched requested value', {
                actualObservedValue: observedValue,
                stateUncertainty: false,
                stateRevision: latestSnap?.stateRevision ?? null,
              });
              finishResolve({
                status: 'verified',
                value,
                requestedValue: value,
                observedValue,
                acknowledged: true,
                verified: true,
                executionUncertain: false,
                failureReason: null,
                persistenceStatus: snapPersistence(),
                deviceId: dev.id,
                registerAddress: address,
                transactionId: requestId,
              });
              return;
            }
            if (observedValue !== null) {
              // Case B: Valid FC06 ACK + mismatching FC03
              this.metrics.writesMismatch += 1;
              this.writeCommands.transition(
                cmd.commandId,
                'VERIFICATION_MISMATCH',
                `FC03 read-back mismatch (requested ${value}, observed ${observedValue})`,
                {
                  actualObservedValue: observedValue,
                  stateUncertainty: true,
                  failureReason: `FC03 read-back mismatch (requested ${value}, observed ${observedValue})`,
                },
              );
              this.stateStore.applyWriteOutcome({
                deviceId: dev.id,
                address,
                verified: false,
                configGeneration: configGenAtQueue,
                observationSeq: this.stateStore.nextObservationSeq(),
              });
              finishResolve({
                status: 'mismatch',
                value,
                requestedValue: value,
                observedValue,
                acknowledged: true,
                verified: false,
                executionUncertain: true,
                failureReason: `FC03 read-back mismatch (requested ${value}, observed ${observedValue})`,
                persistenceStatus: snapPersistence(),
                deviceId: dev.id,
                registerAddress: address,
                transactionId: requestId,
              });
              return;
            }
            // Case C: Valid FC06 ACK + FC03 timeout
            this.metrics.writesUnverifiedTimeout += 1;
            this.writeCommands.transition(
              cmd.commandId,
              'VERIFICATION_TIMEOUT',
              readErr || 'FC03 verification timed out',
              {
                actualObservedValue: null,
                stateUncertainty: true,
                failureReason: readErr || 'FC03 verification timed out',
              },
            );
            this.stateStore.applyWriteOutcome({
              deviceId: dev.id,
              address,
              verified: false,
              configGeneration: configGenAtQueue,
              observationSeq: this.stateStore.nextObservationSeq(),
            });
            finishResolve({
              status: 'unverified_timeout',
              value,
              requestedValue: value,
              observedValue: null,
              acknowledged: true,
              verified: false,
              executionUncertain: true,
              failureReason: readErr || 'FC03 verification timed out',
              persistenceStatus: snapPersistence(),
              deviceId: dev.id,
              registerAddress: address,
              transactionId: requestId,
            });
            return;
          }

          // ackOutcome === 'timed_out'
          if (observedValue === value) {
            // Case D: FC06 ACK timeout + matching FC03
            this.metrics.writesObservedAfterAckTimeout += 1;
            this.writeCommands.transition(
              cmd.commandId,
              'WRITE_ACK_TIMEOUT',
              'FC06 ACK timed out; requested value later observed via FC03',
              {
                actualObservedValue: observedValue,
                stateUncertainty: true,
                failureReason: 'FC06 ACK timed out; requested value was later observed via FC03',
              },
            );
            this.stateStore.applyWriteOutcome({
              deviceId: dev.id,
              address,
              verified: false,
              configGeneration: configGenAtQueue,
              observationSeq: this.stateStore.nextObservationSeq(),
            });
            finishResolve({
              status: 'observed_after_ack_timeout',
              value,
              requestedValue: value,
              observedValue,
              acknowledged: false,
              verified: false,
              executionUncertain: true,
              failureReason: 'FC06 ACK timed out; requested value was later observed via FC03',
              persistenceStatus: snapPersistence(),
              deviceId: dev.id,
              registerAddress: address,
              transactionId: requestId,
            });
            return;
          }

          if (observedValue !== null) {
            // Case E: FC06 ACK timeout + mismatching FC03
            this.metrics.writesMismatch += 1;
            this.writeCommands.transition(
              cmd.commandId,
              'WRITE_ACK_TIMEOUT',
              `FC06 ACK timed out and FC03 observed ${observedValue}`,
              {
                actualObservedValue: observedValue,
                stateUncertainty: true,
                failureReason: `FC06 ACK timed out and FC03 observed ${observedValue}`,
              },
            );
            this.stateStore.applyWriteOutcome({
              deviceId: dev.id,
              address,
              verified: false,
              configGeneration: configGenAtQueue,
              observationSeq: this.stateStore.nextObservationSeq(),
            });
            finishResolve({
              status: 'mismatch_after_ack_timeout',
              value,
              requestedValue: value,
              observedValue,
              acknowledged: false,
              verified: false,
              executionUncertain: true,
              failureReason: `FC06 ACK timed out and FC03 observed ${observedValue}`,
              persistenceStatus: snapPersistence(),
              deviceId: dev.id,
              registerAddress: address,
              transactionId: requestId,
            });
            return;
          }

          // Case F: FC06 ACK timeout + FC03 timeout
          this.metrics.writesUncertain += 1;
          this.writeCommands.transition(
            cmd.commandId,
            'WRITE_ACK_TIMEOUT',
            readErr || 'Both FC06 ACK and FC03 verification timed out',
            {
              actualObservedValue: null,
              stateUncertainty: true,
              failureReason: readErr || 'Both FC06 ACK and FC03 verification timed out',
            },
          );
          this.stateStore.applyWriteOutcome({
            deviceId: dev.id,
            address,
            verified: false,
            configGeneration: configGenAtQueue,
            observationSeq: this.stateStore.nextObservationSeq(),
          });
          finishResolve({
            status: 'unknown',
            value,
            requestedValue: value,
            observedValue: null,
            acknowledged: false,
            verified: false,
            executionUncertain: true,
            failureReason: readErr || 'Both FC06 ACK and FC03 verification timed out',
            persistenceStatus: snapPersistence(),
            deviceId: dev.id,
            registerAddress: address,
            transactionId: requestId,
          });
        },
      };

      bus.writeQueue.push(task);
      this.scheduleDispatch(bus);
    });
  }

  async getBrokerSettings(): Promise<BrokerSettings> {
    const existing = await this.brokerRepo.find({ take: 1 });
    if (existing.length > 0) return existing[0];
    const created = this.brokerRepo.create({
      mqttHost: 'network.saark.in',
      mqttPort: 1884,
      keepAliveSeconds: 60,
      rootTopic: '',
      wireAddressingMode: 'zero-based',
      rawModbusDiagEnabled: true,
      rawModbusTopicFilter: '+/MODBUS/#',
      clientId: 'SAARK_PLATFORM_21D3599C',
    });
    return this.brokerRepo.save(created);
  }

  async updateBrokerSettings(dto: Partial<BrokerSettings>) {
    const current = await this.getBrokerSettings();
    const port =
      dto.mqttPort !== undefined ? Number(dto.mqttPort) : current.mqttPort;
    const keepAlive =
      dto.keepAliveSeconds !== undefined
        ? Number(dto.keepAliveSeconds)
        : current.keepAliveSeconds;

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new BadRequestException('MQTT Port must be between 1 and 65535');
    }
    if (!Number.isInteger(keepAlive) || keepAlive < 5 || keepAlive > 3600) {
      throw new BadRequestException(
        'Keep Alive must be between 5 and 3600 seconds',
      );
    }

    if (dto.mqttHost !== undefined) {
      this.assertTestBrokerSafe(dto.mqttHost);
    }
    current.mqttHost =
      dto.mqttHost !== undefined && dto.mqttHost.trim().length > 0
        ? dto.mqttHost.trim()
        : current.mqttHost;
    current.mqttPort = port;
    current.keepAliveSeconds = keepAlive;
    current.rootTopic =
      dto.rootTopic !== undefined ? dto.rootTopic.trim() : current.rootTopic;
    current.wireAddressingMode =
      dto.wireAddressingMode === 'one-based' ? 'one-based' : 'zero-based';
    current.rawModbusDiagEnabled =
      dto.rawModbusDiagEnabled !== undefined
        ? Boolean(dto.rawModbusDiagEnabled)
        : current.rawModbusDiagEnabled;
    current.rawModbusTopicFilter =
      dto.rawModbusTopicFilter !== undefined &&
        dto.rawModbusTopicFilter.trim().length > 0
        ? dto.rawModbusTopicFilter.trim()
        : current.rawModbusTopicFilter;

    const saved = await this.brokerRepo.save(current);
    this.lastConfiguredBrokerHost = (saved.mqttHost || '').trim();
    if (this.isSimulationBlocked()) {
      this.simulationMode = false;
    }
    this.wireMode =
      saved.wireAddressingMode === 'one-based' ? 'one-based' : 'zero-based';
    if (this.mqttConnected) {
      await this.connect().catch(() => { });
    }
    return {
      ...saved,
      reconnectQueued: this.mqttConnected,
      message: `Broker settings saved (${saved.mqttHost}:${saved.mqttPort})`,
    };
  }
}
