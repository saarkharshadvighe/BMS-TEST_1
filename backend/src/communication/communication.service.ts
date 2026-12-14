import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import mqtt, { MqttClient } from 'mqtt';
import { IHardwareCommunicationService } from './communication.interface';
import { BrokerSettings } from './entities/broker-settings.entity';
import { Device } from '../devices/entities/device.entity';
import {
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
  computeRs485WireTimeMs,
  decodeModbusRtuResponse,
  matchModbusResponse,
  toModbusWireAddress,
  WireAddressingMode,
} from './modbus-raw';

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
  | 'completed'
  | 'failed'
  | 'timed_out'
  | 'aborted'
  | 'uncertain';

interface PendingTx {
  requestId: string;
  deviceId: string;
  topicDeviceId: string;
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
  deadlineMs: number;
  state: TxState;
  completionReason?: string;
  timer: NodeJS.Timeout | null;
  settled: boolean;
  resolve: (res: { registers?: number[]; writeValue?: number }) => void;
  reject: (err: Error) => void;
}

interface QueuedWriteTask {
  requestId: string;
  connectionEpoch: number;
  run: () => Promise<void>;
  cancel: (reason: string) => void;
}

interface TimeoutSignature {
  slaveId: number;
  fc: 3 | 6;
  qtyOrVal: number;
  expiresAtMs: number;
}

interface DeviceBusState {
  topicDeviceId: string;
  inFlight: PendingTx | null;
  writeQueue: QueuedWriteTask[];
  consecutiveWrites: number;
  dispatchScheduled: boolean;
  dispatchTimer: NodeJS.Timeout | null;
  guardUntilMs: number;
  lastTimeoutSignature: TimeoutSignature | null;
  consecutiveTimeouts: number;
  backoffMultiplier: number;
  pollTimer: NodeJS.Timeout | null;
  lastSeenMs: number;
}

interface RangePollState {
  active: boolean;
  deviceId: string;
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
  implements IHardwareCommunicationService, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(CommunicationService.name);
  readonly protocol = 'MQTT' as const;
  private simulationMode = false;
  private client: MqttClient | null = null;
  private mqttConnected = false;
  private mqttError: string | null = null;
  private wireMode: WireAddressingMode = 'zero-based';

  // Per-DEVICE_ID half-duplex RS485 bus state
  private readonly busByDevice = new Map<string, DeviceBusState>();
  // Per-device custom range-poll loops (splits >100 registers into 100-reg chunks)
  private readonly rangePollByDevice = new Map<string, RangePollState>();
  // Bounded echo suppression (max 500 entries, 30s TTL)
  private readonly recentSentReqKeys = new Map<string, number>();
  // Bounded diagnostic log buffer (max 150 entries)
  private readonly modbusLogs: ModbusPacketLog[] = [];
  private logSeq = 0;

  // Global REQ/s token bucket
  private readonly globalReqPerSec = Number(process.env.GLOBAL_REQ_PER_SEC || 200);
  private tokens = this.globalReqPerSec;
  private lastRefillMs = Date.now();

  private readonly pollTimeoutMs = Number(process.env.POLL_TIMEOUT_MS || 2500);
  private readonly writeTimeoutMs = Number(process.env.WRITE_TIMEOUT_MS || 5000);
  private readonly writeQueueCap = Number(process.env.WRITE_QUEUE_CAP || 16);
  private readonly maxWriteBurst = Number(process.env.MAX_WRITE_BURST || 4);
  private readonly postTimeoutGuardMs = Number(process.env.POST_TIMEOUT_GUARD_MS ?? 500);
  private readonly lateResponseWindowMs = Number(process.env.LATE_RESPONSE_WINDOW_MS ?? 5000);
  private shuttingDown = false;
  private connectionEpoch = 0;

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
    publishErrors: 0,
    reconnects: 0,
    writesOk: 0,
    writesUncertain: 0,
    writesCancelled: 0,
    lastRttMs: 0,
  };

  constructor(
    @InjectRepository(BrokerSettings)
    private readonly brokerRepo: Repository<BrokerSettings>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
  ) {}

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
    if (this.isTestIsolationMode()) {
      return;
    }
    if (process.env.MQTT_AUTO_CONNECT === 'true') {
      await this.connect().catch((e) =>
        this.logger.warn(`Auto-connect skipped/failed: ${e.message}`),
      );
    }
  }

  onModuleDestroy() {
    this.shuttingDown = true;
    this.disconnect();
  }

  isHardwareConnected(): boolean {
    return this.mqttConnected;
  }

  async getConnectionStatus(): Promise<'Connected' | 'Not Connected'> {
    return this.mqttConnected ? 'Connected' : 'Not Connected';
  }

  getStatusSummary() {
    return {
      hardwareConnected: this.mqttConnected,
      simulationMode: this.simulationMode,
      statusLabel: this.mqttConnected ? 'Connected' : 'Not Connected',
      mqttError: this.mqttError,
      metrics: { ...this.metrics },
      supportedFutureProtocols: ['MQTT', 'Modbus RTU/TCP', 'LoRaWAN'],
    };
  }

  setSimulationMode(enabled: boolean) {
    this.simulationMode = enabled;
    return this.getStatusSummary();
  }

  private resolveTopicDeviceId(dev: Device): string {
    if (dev.topicDeviceId && dev.topicDeviceId.trim()) return dev.topicDeviceId.trim();
    if (dev.macAddress && dev.macAddress.trim()) {
      return `WM_${dev.macAddress.trim().toUpperCase().replace(/:/g, '')}`;
    }
    return dev.id;
  }

  private getOrCreateBus(topicDeviceId: string): DeviceBusState {
    let st = this.busByDevice.get(topicDeviceId);
    if (!st) {
      st = {
        topicDeviceId,
        inFlight: null,
        writeQueue: [],
        consecutiveWrites: 0,
        dispatchScheduled: false,
        dispatchTimer: null,
        guardUntilMs: 0,
        lastTimeoutSignature: null,
        consecutiveTimeouts: 0,
        backoffMultiplier: 1,
        pollTimer: null,
        lastSeenMs: 0,
      };
      this.busByDevice.set(topicDeviceId, st);
    }
    return st;
  }

  /**
   * Single completion funnel for every active transaction (RES, exception, timeout,
   * publish failure, disconnect, or shutdown). Ensures each transaction settles once
   * and schedules the next queued write without recursive stack growth.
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
    bus.inFlight = null;

    if (finalState === 'timed_out') {
      bus.guardUntilMs = Math.max(bus.guardUntilMs, Date.now() + this.postTimeoutGuardMs);
      bus.lastTimeoutSignature = {
        slaveId: tx.slaveId,
        fc: tx.fc,
        qtyOrVal: tx.qtyOrVal,
        expiresAtMs: Date.now() + this.lateResponseWindowMs,
      };
    }

    if (err) {
      tx.reject(err);
    } else {
      tx.resolve(result ?? {});
    }

    this.scheduleDispatch(bus);
    return true;
  }

  private scheduleDispatch(bus: DeviceBusState) {
    if (this.shuttingDown || !this.mqttConnected) return;
    if (bus.inFlight || bus.writeQueue.length === 0) return;
    if (bus.dispatchScheduled) return;

    const now = Date.now();
    const waitMs = Math.max(0, bus.guardUntilMs - now);
    bus.dispatchScheduled = true;

    const runNext = () => {
      bus.dispatchTimer = null;
      bus.dispatchScheduled = false;
      if (this.shuttingDown || !this.mqttConnected) return;
      if (bus.inFlight || bus.writeQueue.length === 0) return;

      // Yield briefly after maxWriteBurst consecutive writes so normal reads are not starved
      if (bus.consecutiveWrites >= this.maxWriteBurst) {
        bus.consecutiveWrites = 0;
        bus.dispatchScheduled = true;
        bus.dispatchTimer = setTimeout(() => {
          bus.dispatchTimer = null;
          bus.dispatchScheduled = false;
          this.scheduleDispatch(bus);
        }, 25);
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
      void next.run().catch(() => {});
    };

    if (waitMs > 0) {
      bus.dispatchTimer = setTimeout(runNext, waitMs);
    } else {
      queueMicrotask(runNext);
    }
  }

  private takeToken(): boolean {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(
        this.globalReqPerSec,
        this.tokens + elapsedSec * this.globalReqPerSec,
      );
      this.lastRefillMs = now;
    }
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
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

  async publishMqttCommand(dto: {
    topic: string;
    payload: string;
    format: 'hex' | 'json' | 'text';
    qos?: number;
    retain?: boolean;
  }) {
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

    if (topic.includes('/MODBUS/REQ/')) {
      this.recordEcho(topic, buf);
    }
    const qos = dto.qos === 1 ? 1 : 0;
    const retain = Boolean(dto.retain);

    await new Promise<void>((resolve, reject) => {
      this.client!.publish(topic, buf, { qos, retain }, (err) => {
        if (err) return reject(err);
        resolve();
      });
    });

    this.metrics.reqOut += 1;
    this.pushModbusLog({
      direction: 'OUT',
      kind: topic.includes('/MODBUS/REQ/') ? 'REQ' : 'RAW',
      topic,
      hex: this.formatHex(buf),
      textPreview: format !== 'hex' ? rawPayload.slice(0, 120) : undefined,
      decodedSummary,
    });

    return { published: true, topic, format, bytes: buf.length };
  }

  async sendModbusQuickCommand(dto: {
    deviceId: string;
    fc: number;
    address: number;
    qtyOrValue: number;
  }) {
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
      const res = await this.writeRegister(dev, addr, qv, true);
      return { ok: true, fc: 6, address: addr, ...res };
    }
    throw new BadRequestException('Only FC03 (Read) and FC06 (Write) are supported');
  }

  clearModbusLogs() {
    this.modbusLogs.length = 0;
    return { cleared: true };
  }

  private recordEcho(topic: string, frame: Buffer) {
    const key = `${topic}|${frame.toString('hex')}`;
    if (this.recentSentReqKeys.size >= 500) {
      const oldest = this.recentSentReqKeys.keys().next().value;
      if (oldest) this.recentSentReqKeys.delete(oldest);
    }
    this.recentSentReqKeys.set(key, Date.now() + 30000);
  }

  async connect(customClientFactory?: (url: string, opts: mqtt.IClientOptions) => MqttClient) {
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

    this.disconnect();
    this.shuttingDown = false;
    this.connectionEpoch += 1;
    const url = `${useTls ? 'mqtts' : 'mqtt'}://${host}:${port}`;
    this.logger.log(`Connecting MQTT 3.1.1 client to ${url} (clientId=${settings.clientId})`);

    const opts: mqtt.IClientOptions = {
      clientId: settings.clientId || `SAARK_PLATFORM_${Date.now().toString(16)}`,
      protocolVersion: 4,
      keepalive: settings.keepAliveSeconds || 60,
      clean: true,
      reconnectPeriod: 3000,
      resubscribe: true,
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
      this.logger.log(`Connected to MQTT broker ${host}:${port}`);
      if (settings.rawModbusDiagEnabled && settings.rawModbusTopicFilter) {
        this.client?.subscribe(settings.rawModbusTopicFilter, { qos: 0 });
      }
      this.syncOwnedDevicesAndPoll().catch(() => {});
    });

    this.client.on('reconnect', () => {
      this.metrics.reconnects += 1;
    });

    this.client.on('close', () => {
      this.mqttConnected = false;
    });

    this.client.on('error', (err) => {
      this.mqttError = err.message;
      this.mqttConnected = false;
    });

    this.client.on('message', (topic, buf) => {
      this.handleIncomingMqtt(topic, buf);
    });

    return this.getStatusSummary();
  }

  disconnect() {
    this.connectionEpoch += 1;
    for (const rp of this.rangePollByDevice.values()) {
      rp.active = false;
      if (rp.timer) clearTimeout(rp.timer);
      rp.timer = null;
    }
    this.rangePollByDevice.clear();
    for (const st of this.busByDevice.values()) {
      if (st.pollTimer) clearTimeout(st.pollTimer);
      st.pollTimer = null;
      if (st.dispatchTimer) clearTimeout(st.dispatchTimer);
      st.dispatchTimer = null;
      st.dispatchScheduled = false;
      st.consecutiveWrites = 0;
      while (st.writeQueue.length > 0) {
        const queued = st.writeQueue.shift()!;
        this.metrics.writesCancelled += 1;
        queued.cancel('MQTT disconnected before dispatch');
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
  }

  private handleIncomingMqtt(topic: string, buf: Buffer) {
    const parts = topic.split('/');
    const modbusIdx = parts.indexOf('MODBUS');
    if (modbusIdx < 1) return;
    const topicDeviceId = parts[modbusIdx - 1];
    const kind = parts[modbusIdx + 1];
    const topicSlave = Number(parts[modbusIdx + 2] || 0);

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
      this.logger.warn(`Foreign MODBUS/REQ detected on ${topic}`);
      return;
    }

    if (kind !== 'RES') return;
    this.metrics.resIn += 1;

    const decoded = decodeModbusRtuResponse(buf);
    const bus = this.busByDevice.get(topicDeviceId);
    const nowMs = Date.now();
    const rttMs = bus?.inFlight ? nowMs - bus.inFlight.sentAtMs : undefined;

    if (!decoded.valid) {
      this.metrics.invalidRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Invalid RES (${decoded.error || 'CRC/frame error'}) — ignored`,
      });
      return;
    }

    if (!bus || !bus.inFlight) {
      const sig = bus?.lastTimeoutSignature;
      const isLateMatch =
        sig &&
        nowMs <= sig.expiresAtMs &&
        topicSlave === sig.slaveId &&
        decoded.slaveId === sig.slaveId &&
        decoded.functionCode === sig.fc &&
        (sig.fc !== 3 || decoded.registers?.length === sig.qtyOrVal);
      if (isLateMatch) {
        this.metrics.lateRes += 1;
      } else {
        this.metrics.unmatchedRes += 1;
      }
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: isLateMatch
          ? `Late RES after timeout: Slave ${decoded.slaveId} FC0${decoded.functionCode} (ignored safely)`
          : `Unmatched RES: Slave ${decoded.slaveId} FC0${decoded.functionCode}`,
      });
      return;
    }

    const tx = bus.inFlight;
    if (tx.settled || nowMs > tx.deadlineMs) {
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
      this.metrics.unmatchedRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'RES',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Mismatched RES (expected Slave ${tx.slaveId} FC0${tx.fc})`,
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

    if (tx.fc === 3 && buf.length !== tx.expectedFrameLength) {
      this.metrics.invalidRes += 1;
      this.pushModbusLog({
        direction: 'IN',
        kind: 'ERR',
        topic,
        hex: this.formatHex(buf),
        decodedSummary: `Unexpected FC03 frame length ${buf.length} (expected ${tx.expectedFrameLength})`,
      });
      return;
    }

    bus.lastSeenMs = nowMs;
    this.metrics.lastRttMs = rttMs ?? 0;
    this.pushModbusLog({
      direction: 'IN',
      kind: 'RES',
      topic,
      hex: this.formatHex(buf),
      rttMs,
      decodedSummary:
        tx.fc === 3
          ? `Slave ${decoded.slaveId} FC03 OK (${decoded.registers?.length ?? 0} regs)`
          : `Slave ${decoded.slaveId} FC06 ACK Addr=${tx.startAddr} Val=${decoded.writeValue}`,
    });
    this.releaseInFlight(bus, tx, 'completed', 'valid_response', {
      registers: decoded.registers,
      writeValue: decoded.writeValue,
    });
  }

  async syncOwnedDevicesAndPoll() {
    if (!this.client?.connected) return;
    const devices = await this.deviceRepo.find({ where: { deletedAt: IsNull() } });
    const topics = new Set<string>();
    for (const dev of devices) {
      const tid = this.resolveTopicDeviceId(dev);
      topics.add(`${tid}/MODBUS/RES/#`);
      const bus = this.getOrCreateBus(tid);
      if (dev.autoPolling && !bus.pollTimer) {
        this.schedulePoll(dev, tid, bus);
      }
    }
    if (topics.size > 0) {
      this.client.subscribe(Array.from(topics), { qos: 0 });
    }
  }

  private schedulePoll(dev: Device, topicDeviceId: string, bus: DeviceBusState) {
    const run = async () => {
      if (!this.mqttConnected) return;
      const latest = await this.deviceRepo.findOne({
        where: { id: dev.id, deletedAt: IsNull() },
      });
      if (!latest || !latest.autoPolling) {
        bus.pollTimer = null;
        return;
      }

      const rangeActive = this.rangePollByDevice.get(dev.id)?.active === true;
      if (!rangeActive && bus.writeQueue.length === 0) {
        const startAddr = Number(latest.dataAddress) || 150;
        const qty = Math.min(125, Math.max(1, Number(latest.registerCount) || 79));
        await this.readRegisters(latest, startAddr, qty).catch(() => {});
      }

      const wireFloor = Math.ceil(
        computeRs485WireTimeMs(
          8,
          3 + (Number(latest.registerCount) || 79) * 2 + 2,
          latest.baudrate || 9600,
          latest.dataBits || 8,
          latest.parity || 0,
          latest.stopBits || 1,
        ) + 50,
      );
      const baseMs = Math.max(wireFloor, latest.fetchingInterval || 10000);
      const delay = Math.min(60000, baseMs * bus.backoffMultiplier);
      bus.pollTimer = setTimeout(run, delay);
    };
    const jitter = Math.floor(Math.random() * 500);
    bus.pollTimer = setTimeout(run, jitter);
  }

  private buildReqTopic(dev: Device, topicDeviceId: string): string {
    const slave = Number(dev.slaveAddress) || 1;
    return `${topicDeviceId}/MODBUS/REQ/${slave}/${dev.baudrate || 9600}/${dev.dataBits || 8}/${dev.parity || 0}/${dev.stopBits || 1}`;
  }

  async readRegisters(
    dev: Device,
    startAddr: number,
    qty: number,
    opts?: { isVerification?: boolean },
  ): Promise<number[]> {
    if (this.shuttingDown || !this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    const topicDeviceId = this.resolveTopicDeviceId(dev);
    const bus = this.getOrCreateBus(topicDeviceId);
    if (bus.guardUntilMs > Date.now()) {
      if (opts?.isVerification) {
        const waitMs = Math.max(0, bus.guardUntilMs - Date.now());
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      } else {
        throw new BadRequestException('RS485 bus in post-timeout recovery guard');
      }
    }
    if (bus.inFlight) {
      this.metrics.pollsSkippedInflight += 1;
      throw new BadRequestException('RS485 bus busy (in-flight request)');
    }
    if (!opts?.isVerification && bus.writeQueue.length > 0 && bus.consecutiveWrites < this.maxWriteBurst) {
      this.scheduleDispatch(bus);
      throw new BadRequestException('RS485 bus yielded to pending write');
    }
    if (!this.takeToken()) {
      throw new BadRequestException('Global REQ/s rate limit reached');
    }
    bus.consecutiveWrites = 0;

    const slaveId = Number(dev.slaveAddress) || 1;
    const wireStart = toModbusWireAddress(startAddr, this.wireMode);
    const frame = buildModbusRtuReadBytes(slaveId, 3, wireStart, qty);
    const topic = this.buildReqTopic(dev, topicDeviceId);
    this.recordEcho(topic, frame);

    const createdAtMs = Date.now();
    const regs = await new Promise<number[]>((resolve, reject) => {
      const tx: PendingTx = {
        requestId: randomUUID(),
        deviceId: dev.id,
        topicDeviceId,
        fc: 3,
        slaveId,
        startAddr,
        qtyOrVal: qty,
        expectedDataByteCount: qty * 2,
        expectedFrameLength: 5 + qty * 2,
        createdAtMs,
        sentAtMs: createdAtMs,
        deadlineMs: createdAtMs + this.pollTimeoutMs,
        state: 'publishing',
        timer: null,
        settled: false,
        resolve: ({ registers }) => resolve(registers || []),
        reject,
      };

      tx.timer = setTimeout(async () => {
        if (bus.inFlight !== tx || tx.settled) return;
        bus.consecutiveTimeouts += 1;
        this.metrics.pollsTimeout += 1;
        if (bus.consecutiveTimeouts >= 3) {
          bus.backoffMultiplier = Math.min(8, bus.backoffMultiplier * 2);
          await this.deviceRepo.update(dev.id, { connectionStatus: 'Not Connected' }).catch(() => {});
        }
        this.releaseInFlight(
          bus,
          tx,
          'timed_out',
          `FC03 timed out after ${this.pollTimeoutMs}ms`,
          undefined,
          new Error(`FC03 timed out after ${this.pollTimeoutMs}ms`),
        );
      }, this.pollTimeoutMs);

      bus.inFlight = tx;

      this.metrics.reqOut += 1;
      this.pushModbusLog({
        direction: 'OUT',
        kind: 'REQ',
        topic,
        hex: this.formatHex(frame),
        decodedSummary: `Slave ${slaveId} • FC03 Read Start=${startAddr} (wire ${wireStart}) Qty=${qty}`,
      });
      this.client!.publish(topic, frame, { qos: 0 }, (err) => {
        if (err) {
          this.metrics.publishErrors += 1;
          this.releaseInFlight(bus, tx, 'failed', 'MQTT publish failed', undefined, err);
        } else if (!tx.settled && bus.inFlight === tx) {
          tx.state = 'awaiting_response';
        }
      });
    });

    bus.consecutiveTimeouts = 0;
    bus.backoffMultiplier = 1;
    this.metrics.pollsOk += 1;

    // Persist updated register slice to device holdingRegisters
    const bank = Array.isArray(dev.holdingRegisters)
      ? [...dev.holdingRegisters]
      : new Array<number>(1000).fill(0);
    for (let i = 0; i < regs.length && startAddr + i < 1000; i++) {
      bank[startAddr + i] = regs[i];
    }
    await this.deviceRepo.update(dev.id, {
      holdingRegisters: bank,
      connectionStatus: 'Connected',
    });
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
    this.client.subscribe(`${topicDeviceId}/MODBUS/RES/#`, { qos: 0 });
    const bus = this.getOrCreateBus(topicDeviceId);

    const state: RangePollState = {
      active: true,
      deviceId: dev.id,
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

    const runCycle = async () => {
      if (!state.active || !this.mqttConnected) return;
      const latest = await this.deviceRepo.findOne({
        where: { id: dev.id, deletedAt: IsNull() },
      });
      if (!latest) {
        state.active = false;
        this.rangePollByDevice.delete(dev.id);
        return;
      }

      for (let i = 0; i < state.totalChunks; i++) {
        if (!state.active || !this.mqttConnected) return;
        state.currentChunkIndex = i;

        // Wait briefly if bus is busy with a write or another in-flight request
        for (let w = 0; w < 25; w++) {
          if (!state.active || !this.mqttConnected) return;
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
          await this.readRegisters(freshDev, chunkStart, chunkQty);
          state.lastRunAt = new Date().toISOString();
          state.lastError = null;
        } catch (err) {
          state.lastRunAt = new Date().toISOString();
          state.lastError = err instanceof Error ? err.message : String(err);
        }

        if (i < state.totalChunks - 1 && state.active) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }

      if (state.active && this.mqttConnected) {
        state.timer = setTimeout(runCycle, state.intervalMs);
      }
    };

    state.timer = setTimeout(runCycle, 50);
    return this.getRangePollingStatus(dev.id);
  }

  async stopRangePolling(dev: Device) {
    const prev = this.rangePollByDevice.get(dev.id);
    if (prev) {
      prev.active = false;
      if (prev.timer) clearTimeout(prev.timer);
      prev.timer = null;
      this.rangePollByDevice.delete(dev.id);
    }
    const tid = this.resolveTopicDeviceId(dev);
    const bus = this.getOrCreateBus(tid);
    if (this.mqttConnected && dev.autoPolling && !bus.pollTimer) {
      this.schedulePoll(dev, tid, bus);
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
    verifyReadBack = false,
  ): Promise<{ status: 'acked' | 'unknown'; value: number }> {
    if (this.shuttingDown || !this.client?.connected) {
      throw new BadRequestException('MQTT broker is not connected');
    }
    const topicDeviceId = this.resolveTopicDeviceId(dev);
    const bus = this.getOrCreateBus(topicDeviceId);
    if (bus.writeQueue.length >= this.writeQueueCap) {
      throw new BadRequestException('Per-device write queue full (overload protection)');
    }

    const epochAtQueue = this.connectionEpoch;
    const requestId = randomUUID();

    return new Promise((resolve, reject) => {
      let settled = false;
      const finishResolve = (res: { status: 'acked' | 'unknown'; value: number }) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const task: QueuedWriteTask = {
        requestId,
        connectionEpoch: epochAtQueue,
        cancel: (reason: string) => finishReject(new Error(reason)),
        run: async () => {
          if (this.shuttingDown || !this.client?.connected || epochAtQueue !== this.connectionEpoch) {
            finishReject(new Error('MQTT disconnected before write dispatch'));
            return;
          }
          const slaveId = Number(dev.slaveAddress) || 1;
          const wireAddr = toModbusWireAddress(address, this.wireMode);
          const frame = buildModbusRtuWriteSingleBytes(slaveId, wireAddr, value);
          const topic = this.buildReqTopic(dev, topicDeviceId);
          this.recordEcho(topic, frame);

          const createdAtMs = Date.now();
          const outcome = await new Promise<'acked' | 'unknown'>((resOutcome) => {
            const tx: PendingTx = {
              requestId,
              deviceId: dev.id,
              topicDeviceId,
              fc: 6,
              slaveId,
              startAddr: address,
              qtyOrVal: value,
              expectedFrameLength: 8,
              wireAddress: wireAddr,
              expectedWriteValue: value,
              createdAtMs,
              sentAtMs: createdAtMs,
              deadlineMs: createdAtMs + this.writeTimeoutMs,
              state: 'publishing',
              timer: null,
              settled: false,
              resolve: () => resOutcome('acked'),
              reject: () => resOutcome('unknown'),
            };

            tx.timer = setTimeout(() => {
              this.releaseInFlight(
                bus,
                tx,
                'timed_out',
                `FC06 timed out after ${this.writeTimeoutMs}ms`,
                undefined,
                new Error('FC06 write timeout'),
              );
            }, this.writeTimeoutMs);

            bus.inFlight = tx;

            this.metrics.reqOut += 1;
            this.pushModbusLog({
              direction: 'OUT',
              kind: 'REQ',
              topic,
              hex: this.formatHex(frame),
              decodedSummary: `Slave ${slaveId} • FC06 Write Addr=${address} (wire ${wireAddr}) Val=${value}`,
            });
            // Use QoS 0 for FC06 to prevent MQTT.js from queueing/replaying stale actuator writes across reconnects;
            // reliability is enforced at the application layer via FC06 echo + FC03 read-back verification.
            this.client!.publish(topic, frame, { qos: 0 }, (err) => {
              if (err) {
                this.metrics.publishErrors += 1;
                this.releaseInFlight(bus, tx, 'uncertain', 'MQTT publish error', undefined, err);
              } else if (!tx.settled && bus.inFlight === tx) {
                tx.state = 'awaiting_response';
              }
            });
          });

          // Never blind retry FC06 on unknown: perform 1 bounded FC03 read-back verification
          if (outcome === 'unknown' || verifyReadBack) {
            try {
              const read = await this.readRegisters(dev, address, 1, { isVerification: true });
              if (read[0] === value) {
                this.metrics.writesOk += 1;
                finishResolve({ status: 'acked', value });
                return;
              }
            } catch {}
          }
          if (outcome === 'acked') {
            this.metrics.writesOk += 1;
          } else {
            this.metrics.writesUncertain += 1;
          }
          finishResolve({ status: outcome, value });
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
    this.wireMode =
      saved.wireAddressingMode === 'one-based' ? 'one-based' : 'zero-based';
    if (this.mqttConnected) {
      await this.connect().catch(() => {});
    }
    return {
      ...saved,
      reconnectQueued: this.mqttConnected,
      message: `Broker settings saved (${saved.mqttHost}:${saved.mqttPort})`,
    };
  }
}
