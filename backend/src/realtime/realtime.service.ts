import { createHash } from 'crypto';
import { IncomingMessage, Server as HttpServer } from 'http';
import { Socket } from 'net';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { resolveFreshDbAuthUser } from '../common/helpers/write-authz.helper';
import { CommunicationService } from '../communication/communication.service';
import { DeviceStateChangeEvent } from '../communication/device-state.store';
import { DevicesService } from '../devices/devices.service';
import { User } from '../users/entities/user.entity';
import {
  DeviceDeltaPayload,
  DeviceSnapshotPayload,
  REALTIME_SCHEMA_VERSION,
  RealtimeClientMessage,
} from './realtime.types';

interface WsClient {
  id: string;
  socket: Socket;
  user: AuthUser | null;
  tokenExpMs: number;
  authGeneration: number;
  authCacheExpiresAtMs: number;
  authRevalidating: boolean;
  devices: Set<string>;
  initializingDevices: Map<string, { overflow: boolean; deltas: DeviceDeltaPayload[] }>;
  droppedDeltas: number;
  msgWindowStartMs: number;
  msgWindowCount: number;
  closed: boolean;
}

interface PendingDeltaBatch {
  deviceId: string;
  sessionEpoch: number;
  configGeneration: number;
  baseRevision: number;
  stateRevision: number;
  metadataRevision: number;
  persistedRevision: number;
  availability: DeviceStateChangeEvent['availability'];
  connectionStatus: 'Connected' | 'Not Connected';
  isStale: boolean;
  observationAtMs: number | null;
  observedAddresses: Set<number>;
  changedRegisters: Record<number, number>;
  desiredRegisters?: Record<number, number>;
  persistenceStatus: DeviceStateChangeEvent['persistenceStatus'];
  persistenceError?: string | null;
  timer: NodeJS.Timeout | null;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly clients = new Set<WsClient>();
  private readonly deviceRooms = new Map<string, Set<WsClient>>();
  private readonly initializingRooms = new Map<string, Set<WsClient>>();
  private readonly pendingBatches = new Map<string, PendingDeltaBatch>();
  private readonly deviceStreamSeq = new Map<string, number>();
  private readonly maxSubsPerClient = Number(process.env.WS_MAX_SUBS_PER_CLIENT || 100);
  private readonly maxClients = Number(process.env.WS_MAX_CLIENTS || 1000);
  private readonly maxIncomingJsonBytes = Number(process.env.WS_MAX_MSG_BYTES || 65536);
  private readonly maxIncomingMsgsPerSec = Number(process.env.WS_MAX_MSG_PER_SEC || 50);
  private readonly maxInitBufferDeltas = 32;
  private readonly batchWindowMs = Number(process.env.WS_BATCH_MS ?? 150);
  private readonly maxSocketBufferBytes = Number(process.env.WS_MAX_BUFFER_BYTES || 256 * 1024);
  private readonly maxDroppedBeforeDisconnect = Number(process.env.WS_MAX_DROPPED_DELTAS || 50);
  private readonly authTimeoutMs = Number(process.env.WS_AUTH_TIMEOUT_MS || 5000);
  private readonly authCacheTtlMs = Number(process.env.WS_AUTH_CACHE_TTL_MS || 2000);
  private readonly revalidateIntervalMs = Number(process.env.WS_REVALIDATE_INTERVAL_MS || 5000);
  // In production an unset WS_ALLOWED_ORIGINS falls back to CORS_ORIGINS, so the socket
  // accepts the same browser origins as the REST API instead of any origin.
  private readonly allowedOrigins = (
    process.env.WS_ALLOWED_ORIGINS ||
    (process.env.NODE_ENV === 'production' ? process.env.CORS_ORIGINS || '' : '')
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  private unsubStateChange: (() => void) | null = null;
  private unsubCommandChange: (() => void) | null = null;
  private unsubInvalidationBus: (() => void) | null = null;
  private expirySweepTimer: NodeJS.Timeout | null = null;
  private clientSeq = 0;
  private snapshotsSent = 0;
  private deltasSent = 0;
  private metadataDeltasSent = 0;
  private resyncsRequested = 0;
  private backpressureDrops = 0;
  private slowClientDisconnects = 0;
  private authRejections = 0;
  private authInvalidations = 0;
  private revokedSubscriptions = 0;
  private snapshotInitFailures = 0;
  private revisionGaps = 0;
  private maxPendingQueueDepth = 0;
  private authQueryCount = 0;

  constructor(
    private readonly communicationService: CommunicationService,
    private readonly devicesService: DevicesService,
    private readonly jwtService: JwtService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  private getDataSource(): DataSource | undefined {
    return this.dataSource ?? (this.userRepo as any)?.manager?.connection;
  }

  onModuleInit() {
    this.unsubStateChange = this.communicationService.onStateChange((ev) => {
      this.handleStateChange(ev);
    });
    this.unsubCommandChange = this.communicationService.onCommandChange?.((rec) => {
      this.broadcastCommandStatus(rec);
    }) ?? null;
    this.unsubInvalidationBus = RealtimeInvalidationBus.register({
      invalidateUser: (userId) => this.invalidateUser(userId),
      invalidateDevice: (deviceId) => this.invalidateDevice(deviceId),
      invalidateAll: () => this.invalidateAll(),
    });
    this.expirySweepTimer = setInterval(() => {
      void this.sweepAndRevalidateClients();
    }, this.revalidateIntervalMs);
    this.expirySweepTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.unsubStateChange) {
      this.unsubStateChange();
      this.unsubStateChange = null;
    }
    if (this.unsubCommandChange) {
      this.unsubCommandChange();
      this.unsubCommandChange = null;
    }
    if (this.unsubInvalidationBus) {
      this.unsubInvalidationBus();
      this.unsubInvalidationBus = null;
    }
    if (this.expirySweepTimer) {
      clearInterval(this.expirySweepTimer);
      this.expirySweepTimer = null;
    }
    for (const batch of this.pendingBatches.values()) {
      if (batch.timer) clearTimeout(batch.timer);
    }
    this.pendingBatches.clear();
    for (const c of Array.from(this.clients)) {
      this.closeClient(c, 1001, 'Server shutting down');
    }
  }

  attachToHttpServer(server: HttpServer) {
    server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== '/realtime') {
        socket.destroy();
        return;
      }
      if (this.clients.size >= this.maxClients) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
      if (this.allowedOrigins.length > 0) {
        const origin = String(req.headers.origin || '');
        if (!origin || !this.allowedOrigins.includes(origin)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      }
      const key = req.headers['sec-websocket-key'];
      if (!key || Array.isArray(key)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }
      const accept = createHash('sha1')
        .update(key + WS_GUID)
        .digest('base64');

      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '',
          '',
        ].join('\r\n'),
      );

      void this.handleNewSocket(req, socket);
    });
  }

  private async handleNewSocket(req: IncomingMessage, socket: Socket) {
    const client: WsClient = {
      id: `ws_${++this.clientSeq}`,
      socket,
      user: null,
      tokenExpMs: 0,
      authGeneration: 0,
      authCacheExpiresAtMs: 0,
      authRevalidating: false,
      devices: new Set(),
      initializingDevices: new Map(),
      droppedDeltas: 0,
      msgWindowStartMs: Date.now(),
      msgWindowCount: 0,
      closed: false,
    };
    this.clients.add(client);

    const authHdr = req.headers['authorization'];
    if (typeof authHdr === 'string' && authHdr.startsWith('Bearer ')) {
      const ok = await this.authenticateClient(client, authHdr.slice(7).trim());
      if (!ok) {
        this.authRejections += 1;
        this.closeClient(client, 4001, 'Unauthorized');
        return;
      }
    } else {
      const authTimer = setTimeout(() => {
        if (!client.closed && !client.user) {
          this.authRejections += 1;
          this.closeClient(client, 4001, 'Authentication timeout');
        }
      }, this.authTimeoutMs);
      authTimer.unref?.();
    }

    let rxBuf = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      if (client.closed) return;
      rxBuf = Buffer.concat([rxBuf, chunk]);
      if (rxBuf.length > 1024 * 1024) {
        this.closeClient(client, 1009, 'Frame too large');
        return;
      }
      while (rxBuf.length >= 2) {
        const parsed = this.decodeWsFrame(rxBuf);
        if (!parsed) break;
        rxBuf = rxBuf.subarray(parsed.bytesConsumed);
        if (parsed.opcode === 0x8) {
          this.closeClient(client, 1000, 'Client closed');
          return;
        }
        if (parsed.opcode === 0x9) {
          this.sendControlFrame(client.socket, 0x0a, parsed.payload);
          continue;
        }
        if (parsed.opcode === 0x1) {
          if (parsed.payload.length > this.maxIncomingJsonBytes) {
            this.sendJson(client, { type: 'subscription:error', error: 'Message too large' });
            this.closeClient(client, 1009, 'Message too large');
            return;
          }
          void this.handleClientText(client, parsed.payload.toString('utf8'));
        }
      }
    });

    socket.on('close', () => this.cleanupClient(client));
    socket.on('error', () => this.cleanupClient(client));
  }

  private async resolveFreshUser(jwtUser: AuthUser): Promise<AuthUser | null> {
    this.authQueryCount += 1;
    const ds = this.getDataSource();
    if (ds) {
      return resolveFreshDbAuthUser({ dataSource: ds, user: jwtUser });
    }
    const u = await this.userRepo.findOne({ where: { id: jwtUser.userId, deletedAt: IsNull() } });
    if (!u || !u.isEnabled) return null;
    return jwtUser;
  }

  private async authenticateClient(client: WsClient, token: string): Promise<boolean> {
    if (!token) return false;
    const authGenBefore = client.authGeneration;
    try {
      const payload = this.jwtService.verify(token) as any;
      if (!payload?.sub) return false;
      const jwtUser: AuthUser = {
        userId: payload.sub,
        username: payload.username,
        email: payload.email || '',
        fullName: payload.fullName || '',
        workspace: payload.workspace,
        activeAssignment: payload.activeAssignment,
        assignments: payload.assignments || [],
      };
      const freshUser = await this.resolveFreshUser(jwtUser);
      if (!freshUser || client.closed || client.authGeneration !== authGenBefore) {
        return false;
      }

      client.user = freshUser;
      client.tokenExpMs = payload.exp ? Number(payload.exp) * 1000 : Date.now() + 3600000;
      client.authGeneration += 1;
      client.authCacheExpiresAtMs = Date.now() + this.authCacheTtlMs;
      this.sendJson(client, {
        type: 'auth:ack',
        schemaVersion: REALTIME_SCHEMA_VERSION,
        userId: client.user.userId,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async ensureFreshClientAuth(client: WsClient, forceDb = false): Promise<AuthUser | null> {
    if (client.closed || !client.user) return null;
    const now = Date.now();
    if (client.tokenExpMs <= now) {
      this.authRejections += 1;
      this.closeClient(client, 4001, 'Token expired');
      return null;
    }
    if (!forceDb && client.authCacheExpiresAtMs > now) {
      return client.user;
    }
    const genBefore = client.authGeneration;
    const fresh = await this.resolveFreshUser(client.user);
    if (!fresh || client.closed || client.authGeneration !== genBefore) {
      if (!client.closed) {
        this.authRejections += 1;
        this.closeClient(client, 4001, 'Access revoked');
      }
      return null;
    }
    client.user = fresh;
    client.authCacheExpiresAtMs = Date.now() + this.authCacheTtlMs;
    return fresh;
  }

  private async handleClientText(client: WsClient, raw: string) {
    const now = Date.now();
    if (now - client.msgWindowStartMs >= 1000) {
      client.msgWindowStartMs = now;
      client.msgWindowCount = 0;
    }
    client.msgWindowCount += 1;
    if (client.msgWindowCount > this.maxIncomingMsgsPerSec) {
      this.sendJson(client, { type: 'subscription:error', error: 'Message rate limit exceeded' });
      this.closeClient(client, 1008, 'Rate limit exceeded');
      return;
    }

    if (client.user && client.tokenExpMs <= now) {
      this.authRejections += 1;
      this.closeClient(client, 4001, 'Token expired');
      return;
    }

    let msg: RealtimeClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      this.sendJson(client, { type: 'subscription:error', error: 'Invalid JSON' });
      return;
    }
    if (!msg || typeof msg !== 'object') {
      this.sendJson(client, { type: 'subscription:error', error: 'Invalid message' });
      return;
    }

    if (msg.type === 'ping') {
      this.sendJson(client, { type: 'pong', ts: Date.now() });
      return;
    }

    if (msg.type === 'auth') {
      const ok = await this.authenticateClient(client, String(msg.token || ''));
      if (!ok) {
        this.authRejections += 1;
        this.sendJson(client, { type: 'subscription:error', error: 'Invalid or expired token' });
        this.closeClient(client, 4001, 'Unauthorized');
      }
      return;
    }

    const freshUser = await this.ensureFreshClientAuth(client, false);
    if (!freshUser) {
      this.sendJson(client, { type: 'subscription:error', error: 'Authentication required or expired' });
      this.closeClient(client, 4001, 'Unauthorized');
      return;
    }

    if (msg.type === 'device:subscribe' && msg.deviceId) {
      await this.subscribeDevice(client, String(msg.deviceId));
    } else if (msg.type === 'device:unsubscribe' && msg.deviceId) {
      this.unsubscribeDevice(client, String(msg.deviceId));
      this.sendJson(client, { type: 'subscription:ack', action: 'unsubscribe', deviceId: msg.deviceId });
    } else if (msg.type === 'device:resync' && msg.deviceId) {
      await this.sendSnapshotForAuthorizedDevice(client, String(msg.deviceId));
    } else if (msg.type === 'scope:subscribe') {
      const authGen = client.authGeneration;
      try {
        const list = await this.devicesService.findAll(freshUser, msg.towerId);
        if (client.closed || client.authGeneration !== authGen) return;
        const bounded = list.slice(0, this.maxSubsPerClient);
        let subscribedCount = 0;
        for (const dev of bounded) {
          if (client.closed || client.authGeneration !== authGen) return;
          if (client.devices.size >= this.maxSubsPerClient) break;
          const ok = await this.subscribeDevice(client, dev.id);
          if (ok) subscribedCount += 1;
        }
        if (!client.closed && client.authGeneration === authGen) {
          this.sendJson(client, {
            type: 'subscription:ack',
            action: 'scope:subscribe',
            towerId: msg.towerId ?? null,
            count: subscribedCount,
          });
        }
      } catch (err: any) {
        this.sendJson(client, {
          type: 'subscription:error',
          error: err?.message || 'Scope subscription denied',
        });
      }
    }
  }

  private addToInitializingRoom(client: WsClient, deviceId: string) {
    client.initializingDevices.set(deviceId, { overflow: false, deltas: [] });
    let set = this.initializingRooms.get(deviceId);
    if (!set) {
      set = new Set();
      this.initializingRooms.set(deviceId, set);
    }
    set.add(client);
  }

  private removeFromInitializingRoom(client: WsClient, deviceId: string) {
    client.initializingDevices.delete(deviceId);
    const set = this.initializingRooms.get(deviceId);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        this.initializingRooms.delete(deviceId);
      }
    }
  }

  private nextStreamSeq(deviceId: string): number {
    const next = (this.deviceStreamSeq.get(deviceId) ?? 0) + 1;
    this.deviceStreamSeq.set(deviceId, next);
    return next;
  }

  private async subscribeDevice(client: WsClient, deviceId: string): Promise<boolean> {
    if (client.closed || !client.user) return false;
    if (
      !client.devices.has(deviceId) &&
      !client.initializingDevices.has(deviceId) &&
      client.devices.size + client.initializingDevices.size >= this.maxSubsPerClient
    ) {
      this.sendJson(client, {
        type: 'subscription:error',
        deviceId,
        error: `Subscription limit (${this.maxSubsPerClient}) reached`,
      });
      return false;
    }

    const authGen = client.authGeneration;
    // Register initializing buffer BEFORE async DB authorization & snapshot capture (GD-OPEN-02)
    this.addToInitializingRoom(client, deviceId);

    const freshUser = await this.ensureFreshClientAuth(client, true);
    if (!freshUser || client.closed || client.authGeneration !== authGen || !client.initializingDevices.has(deviceId)) {
      this.removeFromInitializingRoom(client, deviceId);
      this.snapshotInitFailures += 1;
      return false;
    }

    let snap: DeviceSnapshotPayload | null = null;
    try {
      const dev = await this.devicesService.findOne(freshUser, deviceId);
      if (client.closed || client.authGeneration !== authGen || !client.initializingDevices.has(deviceId)) {
        this.removeFromInitializingRoom(client, deviceId);
        this.snapshotInitFailures += 1;
        return false;
      }
      const rawSnap = this.communicationService.getAuthoritativeSnapshot(dev as any);
      const streamSeq = this.deviceStreamSeq.get(deviceId) ?? 0;
      snap = {
        schemaVersion: REALTIME_SCHEMA_VERSION,
        deviceId: rawSnap.deviceId,
        sessionEpoch: rawSnap.sessionEpoch,
        configGeneration: rawSnap.configGeneration,
        streamSeq,
        stateRevision: rawSnap.stateRevision,
        metadataRevision: rawSnap.metadataRevision,
        persistedRevision: rawSnap.persistedRevision,
        availability: rawSnap.availability,
        connectionStatus: rawSnap.connectionStatus,
        lastSuccessAt: rawSnap.lastSuccessAtMs ? new Date(rawSnap.lastSuccessAtMs).toISOString() : null,
        dataAgeMs: rawSnap.dataAgeMs,
        isStale: rawSnap.isStale,
        registerValues: rawSnap.registers,
        registerValidity: rawSnap.validity,
        registerObservedAtMs: rawSnap.registerObservedAtMs,
        desiredRegisters: rawSnap.desiredRegisters,
        persistencePending: rawSnap.persistencePending,
        persistenceError: rawSnap.persistenceError,
      };
    } catch (err: any) {
      this.removeFromInitializingRoom(client, deviceId);
      this.snapshotInitFailures += 1;
      this.sendJson(client, {
        type: 'subscription:error',
        deviceId,
        error: err?.message || 'Access denied',
      });
      return false;
    }

    const initBuf = client.initializingDevices.get(deviceId);
    this.removeFromInitializingRoom(client, deviceId);

    // Final synchronous auth check before joining active room and transmitting snapshot
    if (client.closed || client.authGeneration !== authGen || !snap) {
      this.snapshotInitFailures += 1;
      return false;
    }

    client.devices.add(deviceId);
    let room = this.deviceRooms.get(deviceId);
    if (!room) {
      room = new Set();
      this.deviceRooms.set(deviceId, room);
    }
    room.add(client);

    this.sendJson(client, { type: 'device:snapshot', ...snap });
    this.snapshotsSent += 1;

    if (initBuf?.overflow) {
      this.resyncsRequested += 1;
      this.sendJson(client, { type: 'device:resync_required', deviceId });
    } else if (initBuf && initBuf.deltas.length > 0) {
      for (const delta of initBuf.deltas) {
        if (
          delta.stateRevision > snap.stateRevision ||
          delta.metadataRevision > snap.metadataRevision ||
          delta.streamSeq > snap.streamSeq
        ) {
          this.sendJson(client, { type: 'device:delta', ...delta });
          this.deltasSent += 1;
        }
      }
    }

    this.sendJson(client, { type: 'subscription:ack', action: 'subscribe', deviceId });
    return true;
  }

  private async sendSnapshotForAuthorizedDevice(client: WsClient, deviceId: string): Promise<boolean> {
    if (client.closed || !client.user) return false;
    const authGen = client.authGeneration;
    const freshUser = await this.ensureFreshClientAuth(client, true);
    if (!freshUser || client.closed || client.authGeneration !== authGen) {
      return false;
    }
    try {
      const dev = await this.devicesService.findOne(freshUser, deviceId);
      if (client.closed || client.authGeneration !== authGen) {
        return false;
      }
      const rawSnap = this.communicationService.getAuthoritativeSnapshot(dev as any);
      const payload: DeviceSnapshotPayload = {
        schemaVersion: REALTIME_SCHEMA_VERSION,
        deviceId: rawSnap.deviceId,
        sessionEpoch: rawSnap.sessionEpoch,
        configGeneration: rawSnap.configGeneration,
        streamSeq: this.deviceStreamSeq.get(deviceId) ?? 0,
        stateRevision: rawSnap.stateRevision,
        metadataRevision: rawSnap.metadataRevision,
        persistedRevision: rawSnap.persistedRevision,
        availability: rawSnap.availability,
        connectionStatus: rawSnap.connectionStatus,
        lastSuccessAt: rawSnap.lastSuccessAtMs ? new Date(rawSnap.lastSuccessAtMs).toISOString() : null,
        dataAgeMs: rawSnap.dataAgeMs,
        isStale: rawSnap.isStale,
        registerValues: rawSnap.registers,
        registerValidity: rawSnap.validity,
        registerObservedAtMs: rawSnap.registerObservedAtMs,
        desiredRegisters: rawSnap.desiredRegisters,
        persistencePending: rawSnap.persistencePending,
        persistenceError: rawSnap.persistenceError,
      };
      this.sendJson(client, { type: 'device:snapshot', ...payload });
      this.snapshotsSent += 1;
      return true;
    } catch (err: any) {
      this.unsubscribeDevice(client, deviceId);
      this.sendJson(client, {
        type: 'subscription:error',
        deviceId,
        error: err?.message || 'Access denied',
      });
      return false;
    }
  }

  private unsubscribeDevice(client: WsClient, deviceId: string) {
    this.removeFromInitializingRoom(client, deviceId);
    client.devices.delete(deviceId);
    const room = this.deviceRooms.get(deviceId);
    if (room) {
      room.delete(client);
      if (room.size === 0) {
        this.deviceRooms.delete(deviceId);
        const batch = this.pendingBatches.get(deviceId);
        if (batch?.timer) clearTimeout(batch.timer);
        this.pendingBatches.delete(deviceId);
      }
    }
  }

  private handleStateChange(ev: DeviceStateChangeEvent) {
    const room = this.deviceRooms.get(ev.deviceId);
    const initRoom = this.initializingRooms.get(ev.deviceId);
    if ((!room || room.size === 0) && (!initRoom || initRoom.size === 0)) return;

    let batch = this.pendingBatches.get(ev.deviceId);
    if (!batch) {
      batch = {
        deviceId: ev.deviceId,
        sessionEpoch: ev.sessionEpoch,
        configGeneration: ev.configGeneration,
        baseRevision: Math.max(0, ev.stateRevision - 1),
        stateRevision: ev.stateRevision,
        metadataRevision: ev.metadataRevision,
        persistedRevision: ev.persistedRevision,
        availability: ev.availability,
        connectionStatus: ev.connectionStatus,
        isStale: ev.isStale,
        observationAtMs: ev.observationAtMs,
        observedAddresses: new Set(ev.observedAddresses ?? ev.changedAddresses ?? []),
        changedRegisters: { ...ev.changedValues },
        desiredRegisters: ev.desiredRegisters,
        persistenceStatus: ev.persistenceStatus,
        persistenceError: ev.persistenceError,
        timer: null,
      };
      this.pendingBatches.set(ev.deviceId, batch);
      if (this.pendingBatches.size > this.maxPendingQueueDepth) {
        this.maxPendingQueueDepth = this.pendingBatches.size;
      }
    } else {
      batch.sessionEpoch = ev.sessionEpoch;
      batch.configGeneration = ev.configGeneration;
      batch.stateRevision = ev.stateRevision;
      batch.metadataRevision = Math.max(batch.metadataRevision, ev.metadataRevision);
      batch.persistedRevision = ev.persistedRevision;
      batch.availability = ev.availability;
      batch.connectionStatus = ev.connectionStatus;
      batch.isStale = ev.isStale;
      batch.observationAtMs = ev.observationAtMs;
      batch.persistenceStatus = ev.persistenceStatus;
      batch.persistenceError = ev.persistenceError;
      if (ev.desiredRegisters) batch.desiredRegisters = ev.desiredRegisters;
      for (const a of ev.observedAddresses ?? ev.changedAddresses ?? []) {
        batch.observedAddresses.add(a);
      }
      Object.assign(batch.changedRegisters, ev.changedValues);
    }

    if (!batch.timer) {
      batch.timer = setTimeout(() => {
        batch!.timer = null;
        this.flushBatch(ev.deviceId);
      }, this.batchWindowMs);
      batch.timer.unref?.();
    }
  }

  private flushBatch(deviceId: string) {
    const batch = this.pendingBatches.get(deviceId);
    if (!batch) return;
    this.pendingBatches.delete(deviceId);

    const room = this.deviceRooms.get(deviceId);
    const initRoom = this.initializingRooms.get(deviceId);
    if ((!room || room.size === 0) && (!initRoom || initRoom.size === 0)) return;

    const metadataOnly = Object.keys(batch.changedRegisters).length === 0;
    const payload: DeviceDeltaPayload = {
      schemaVersion: REALTIME_SCHEMA_VERSION,
      deviceId: batch.deviceId,
      sessionEpoch: batch.sessionEpoch,
      configGeneration: batch.configGeneration,
      streamSeq: this.nextStreamSeq(batch.deviceId),
      baseRevision: batch.baseRevision,
      stateRevision: batch.stateRevision,
      metadataRevision: batch.metadataRevision,
      persistedRevision: batch.persistedRevision,
      availability: batch.availability,
      connectionStatus: batch.connectionStatus,
      isStale: batch.isStale,
      observationAt: batch.observationAtMs ? new Date(batch.observationAtMs).toISOString() : null,
      observedAddresses: Array.from(batch.observedAddresses),
      changedRegisters: batch.changedRegisters,
      desiredRegisters: batch.desiredRegisters,
      persistenceStatus: batch.persistenceStatus,
      persistenceError: batch.persistenceError ?? null,
      metadataOnly,
    };

    if (initRoom) {
      for (const initClient of Array.from(initRoom)) {
        const buf = initClient.initializingDevices.get(deviceId);
        if (!buf || initClient.closed) continue;
        if (buf.deltas.length >= this.maxInitBufferDeltas) {
          buf.overflow = true;
        } else {
          buf.deltas.push(payload);
        }
      }
    }

    if (!room || room.size === 0) return;

    const encoded = this.encodeTextFrame(JSON.stringify({ type: 'device:delta', ...payload }));
    for (const client of Array.from(room)) {
      if (client.closed || !client.user || client.authRevalidating || !client.devices.has(deviceId)) continue;
      if (client.tokenExpMs <= Date.now()) {
        this.authRejections += 1;
        this.closeClient(client, 4001, 'Token expired');
        continue;
      }
      if (client.socket.writableLength > this.maxSocketBufferBytes) {
        client.droppedDeltas += 1;
        this.backpressureDrops += 1;
        if (client.droppedDeltas >= this.maxDroppedBeforeDisconnect) {
          this.slowClientDisconnects += 1;
          this.closeClient(client, 1008, 'Slow client backpressure');
        } else if (client.droppedDeltas === 1) {
          this.resyncsRequested += 1;
          this.revisionGaps += 1;
          this.sendJson(client, { type: 'device:resync_required', deviceId });
        }
        continue;
      }
      client.droppedDeltas = 0;
      if (client.socket.writable) {
        client.socket.write(encoded);
        this.deltasSent += 1;
        if (metadataOnly) this.metadataDeltasSent += 1;
      }
    }
  }

  private broadcastCommandStatus(rec: any) {
    if (!rec || !rec.deviceId) return;
    const room = this.deviceRooms.get(rec.deviceId);
    if (!room || room.size === 0) return;

    const payload = {
      type: 'command:status',
      commandId: rec.commandId,
      deviceId: rec.deviceId,
      registerAddress: rec.registerAddress,
      requestedValue: rec.requestedValue,
      actualObservedValue: rec.actualObservedValue,
      state: rec.state,
      stateUncertainty: rec.stateUncertainty,
      persistenceStatus: rec.persistenceStatus,
      failureReason: rec.failureReason,
      updatedAt: rec.updatedAt,
    };

    const encoded = this.encodeTextFrame(JSON.stringify(payload));
    for (const client of Array.from(room)) {
      if (
        client.closed ||
        !client.user ||
        client.authRevalidating ||
        !client.devices.has(rec.deviceId)
      ) {
        continue;
      }
      if (client.tokenExpMs <= Date.now()) {
        this.authRejections += 1;
        this.closeClient(client, 4001, 'Token expired');
        continue;
      }
      if (client.socket.writableLength > this.maxSocketBufferBytes) {
        continue;
      }
      if (client.socket.writable) {
        client.socket.write(encoded);
        this.deltasSent += 1;
      }
    }
  }

  async invalidateUser(userId: string) {
    this.authInvalidations += 1;
    for (const c of Array.from(this.clients)) {
      if (c.user?.userId === userId) {
        c.authGeneration += 1;
        c.authCacheExpiresAtMs = 0;
        this.revokedSubscriptions += c.devices.size + c.initializingDevices.size;
        this.closeClient(c, 4001, 'Access revoked');
      }
    }
  }

  invalidateDevice(deviceId: string) {
    this.authInvalidations += 1;
    const initRoom = this.initializingRooms.get(deviceId);
    if (initRoom) {
      for (const c of Array.from(initRoom)) {
        c.authGeneration += 1;
        c.authCacheExpiresAtMs = 0;
        this.removeFromInitializingRoom(c, deviceId);
        this.revokedSubscriptions += 1;
        this.sendJson(c, {
          type: 'subscription:error',
          deviceId,
          error: 'Device removed or access revoked',
        });
      }
    }
    const room = this.deviceRooms.get(deviceId);
    if (!room) return;
    for (const c of Array.from(room)) {
      c.authCacheExpiresAtMs = 0;
      this.unsubscribeDevice(c, deviceId);
      this.revokedSubscriptions += 1;
      this.sendJson(c, {
        type: 'subscription:error',
        deviceId,
        error: 'Device removed or access revoked',
      });
    }
  }

  async invalidateAll() {
    this.authInvalidations += 1;
    // Immediately suspend deliveries & bump authGeneration before async DB sweep (GD-PENDING-01)
    for (const c of Array.from(this.clients)) {
      c.authRevalidating = true;
      c.authCacheExpiresAtMs = 0;
      c.authGeneration += 1;
      for (const devId of Array.from(c.initializingDevices.keys())) {
        this.removeFromInitializingRoom(c, devId);
      }
    }
    await this.sweepAndRevalidateClients();
  }

  private async sweepAndRevalidateClients() {
    for (const c of Array.from(this.clients)) {
      if (c.closed || !c.user) continue;
      const freshUser = await this.ensureFreshClientAuth(c, true);
      if (!freshUser) continue;

      const gen = c.authGeneration;
      for (const devId of Array.from(c.devices)) {
        if (c.closed || c.authGeneration !== gen) break;
        try {
          await this.devicesService.findOne(freshUser, devId);
        } catch {
          if (!c.closed && c.authGeneration === gen) {
            this.unsubscribeDevice(c, devId);
            this.revokedSubscriptions += 1;
            this.sendJson(c, {
              type: 'subscription:error',
              deviceId: devId,
              error: 'Device access revoked',
            });
          }
        }
      }
      if (!c.closed && c.authGeneration === gen) {
        c.authRevalidating = false;
      }
    }
  }

  private sendJson(client: WsClient, obj: any): boolean {
    if (client.closed || !client.socket.writable) return false;
    const frame = this.encodeTextFrame(JSON.stringify(obj));
    if (client.socket.writableLength + frame.length > this.maxSocketBufferBytes) {
      if (obj?.type !== 'device:resync_required') {
        client.droppedDeltas += 1;
        this.backpressureDrops += 1;
      }
      if (
        obj?.type === 'device:resync_required' ||
        client.droppedDeltas >= this.maxDroppedBeforeDisconnect ||
        client.socket.writableLength > this.maxSocketBufferBytes * 2
      ) {
        this.slowClientDisconnects += 1;
        this.closeClient(client, 1008, 'Slow client backpressure');
      }
      return false;
    }
    client.socket.write(frame);
    return true;
  }

  private closeClient(client: WsClient, code: number, reason: string) {
    if (client.closed) return;
    client.closed = true;
    client.authGeneration += 1;
    try {
      const rBuf = Buffer.from(reason, 'utf8');
      const body = Buffer.alloc(2 + rBuf.length);
      body.writeUInt16BE(code, 0);
      rBuf.copy(body, 2);
      this.sendControlFrame(client.socket, 0x08, body);
      client.socket.end();
    } catch {}
    this.cleanupClient(client);
  }

  private cleanupClient(client: WsClient) {
    client.closed = true;
    this.clients.delete(client);
    for (const devId of Array.from(client.initializingDevices.keys())) {
      this.removeFromInitializingRoom(client, devId);
    }
    for (const devId of Array.from(client.devices)) {
      this.unsubscribeDevice(client, devId);
    }
  }

  private encodeTextFrame(text: string): Buffer {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    if (len < 126) {
      const hdr = Buffer.from([0x81, len]);
      return Buffer.concat([hdr, payload]);
    }
    if (len < 65536) {
      const hdr = Buffer.alloc(4);
      hdr[0] = 0x81;
      hdr[1] = 126;
      hdr.writeUInt16BE(len, 2);
      return Buffer.concat([hdr, payload]);
    }
    const hdr = Buffer.alloc(10);
    hdr[0] = 0x81;
    hdr[1] = 127;
    hdr.writeBigUInt64BE(BigInt(len), 2);
    return Buffer.concat([hdr, payload]);
  }

  private sendControlFrame(socket: Socket, opcode: number, payload: Buffer) {
    if (!socket.writable) return;
    const len = Math.min(125, payload.length);
    const hdr = Buffer.from([0x80 | (opcode & 0x0f), len]);
    socket.write(Buffer.concat([hdr, payload.subarray(0, len)]));
  }

  private decodeWsFrame(buf: Buffer): { opcode: number; payload: Buffer; bytesConsumed: number } | null {
    if (buf.length < 2) return null;
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let payloadLen = buf[1] & 0x7f;
    let offset = 2;
    if (payloadLen === 126) {
      if (buf.length < 4) return null;
      payloadLen = buf.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (buf.length < 10) return null;
      payloadLen = Number(buf.readBigUInt64BE(2));
      offset = 10;
    }
    const maskLen = masked ? 4 : 0;
    if (buf.length < offset + maskLen + payloadLen) return null;
    const mask = masked ? buf.subarray(offset, offset + 4) : null;
    offset += maskLen;
    const payload = Buffer.from(buf.subarray(offset, offset + payloadLen));
    if (mask) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i % 4];
      }
    }
    return { opcode, payload, bytesConsumed: offset + payloadLen };
  }

  getMetrics() {
    let activeSubscriptions = 0;
    for (const room of this.deviceRooms.values()) {
      activeSubscriptions += room.size;
    }
    return {
      connectedClients: this.clients.size,
      activeDeviceRooms: this.deviceRooms.size,
      activeSubscriptions,
      pendingDeltaBatches: this.pendingBatches.size,
      maxPendingQueueDepth: this.maxPendingQueueDepth,
      snapshotsSent: this.snapshotsSent,
      deltasSent: this.deltasSent,
      metadataDeltasSent: this.metadataDeltasSent,
      resyncsRequested: this.resyncsRequested,
      revisionGaps: this.revisionGaps,
      backpressureDrops: this.backpressureDrops,
      slowClientDisconnects: this.slowClientDisconnects,
      authRejections: this.authRejections,
      authInvalidations: this.authInvalidations,
      revokedSubscriptions: this.revokedSubscriptions,
      snapshotInitFailures: this.snapshotInitFailures,
      authQueryCount: this.authQueryCount,
    };
  }
}
