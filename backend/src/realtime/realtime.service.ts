import { createHash } from 'crypto';
import { IncomingMessage, Server as HttpServer } from 'http';
import { Socket } from 'net';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuthUser } from '../common/decorators/current-user.decorator';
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
  devices: Set<string>;
  droppedDeltas: number;
  closed: boolean;
}

interface PendingDeltaBatch {
  deviceId: string;
  sessionEpoch: number;
  configGeneration: number;
  baseRevision: number;
  stateRevision: number;
  persistedRevision: number;
  availability: DeviceStateChangeEvent['availability'];
  observationAtMs: number | null;
  changedRegisters: Record<number, number>;
  persistenceStatus: DeviceStateChangeEvent['persistenceStatus'];
  timer: NodeJS.Timeout | null;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly clients = new Set<WsClient>();
  private readonly deviceRooms = new Map<string, Set<WsClient>>();
  private readonly pendingBatches = new Map<string, PendingDeltaBatch>();
  private readonly maxSubsPerClient = Number(process.env.WS_MAX_SUBS_PER_CLIENT || 100);
  private readonly batchWindowMs = Number(process.env.WS_BATCH_MS ?? 150);
  private readonly maxSocketBufferBytes = 256 * 1024;
  private readonly maxDroppedBeforeDisconnect = 50;
  private readonly authTimeoutMs = Number(process.env.WS_AUTH_TIMEOUT_MS || 5000);
  private readonly revalidateIntervalMs = Number(process.env.WS_REVALIDATE_INTERVAL_MS || 5000);
  private readonly allowedOrigins = (process.env.WS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  private unsubStateChange: (() => void) | null = null;
  private expirySweepTimer: NodeJS.Timeout | null = null;
  private clientSeq = 0;
  private snapshotsSent = 0;
  private deltasSent = 0;
  private resyncsRequested = 0;
  private backpressureDrops = 0;
  private authRejections = 0;

  constructor(
    private readonly communicationService: CommunicationService,
    private readonly devicesService: DevicesService,
    private readonly jwtService: JwtService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  onModuleInit() {
    this.unsubStateChange = this.communicationService.onStateChange((ev) => {
      this.handleStateChange(ev);
    });
    this.expirySweepTimer = setInterval(() => {
      void this.sweepAndRevalidateClients();
    }, this.revalidateIntervalMs);
  }

  onModuleDestroy() {
    if (this.unsubStateChange) {
      this.unsubStateChange();
      this.unsubStateChange = null;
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
      devices: new Set(),
      droppedDeltas: 0,
      closed: false,
    };
    this.clients.add(client);

    // Support Bearer Authorization header (native/server clients) without requiring URL tokens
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
          this.sendControlFrame(client.socket, 0x0a, parsed.payload); // PONG
          continue;
        }
        if (parsed.opcode === 0x1) {
          void this.handleClientText(client, parsed.payload.toString('utf8'));
        }
      }
    });

    socket.on('close', () => this.cleanupClient(client));
    socket.on('error', () => this.cleanupClient(client));
  }

  private async authenticateClient(client: WsClient, token: string): Promise<boolean> {
    if (!token) return false;
    try {
      const payload = this.jwtService.verify(token) as any;
      if (!payload?.sub) return false;
      const userEntity = await this.userRepo.findOne({
        where: { id: payload.sub, deletedAt: IsNull() },
      });
      if (!userEntity || !userEntity.isEnabled) return false;

      client.user = {
        userId: payload.sub,
        username: payload.username,
        email: userEntity.email || '',
        fullName: userEntity.fullName || '',
        workspace: payload.workspace,
        activeAssignment: payload.activeAssignment,
        assignments: payload.assignments || [],
      };
      client.tokenExpMs = payload.exp ? Number(payload.exp) * 1000 : Date.now() + 3600000;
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

  private async handleClientText(client: WsClient, raw: string) {
    if (client.user && client.tokenExpMs <= Date.now()) {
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

    if (!client.user || client.tokenExpMs <= Date.now()) {
      this.sendJson(client, { type: 'subscription:error', error: 'Authentication required or expired' });
      this.closeClient(client, 4001, 'Unauthorized');
      return;
    }

    if (msg.type === 'device:subscribe' && msg.deviceId) {
      await this.subscribeDevice(client, msg.deviceId);
    } else if (msg.type === 'device:unsubscribe' && msg.deviceId) {
      this.unsubscribeDevice(client, msg.deviceId);
      this.sendJson(client, { type: 'subscription:ack', action: 'unsubscribe', deviceId: msg.deviceId });
    } else if (msg.type === 'device:resync' && msg.deviceId) {
      await this.sendSnapshotForAuthorizedDevice(client, msg.deviceId);
    } else if (msg.type === 'scope:subscribe') {
      try {
        const list = await this.devicesService.findAll(client.user, msg.towerId);
        const bounded = list.slice(0, this.maxSubsPerClient);
        for (const dev of bounded) {
          if (client.devices.size >= this.maxSubsPerClient) break;
          await this.subscribeDevice(client, dev.id);
        }
        this.sendJson(client, {
          type: 'subscription:ack',
          action: 'scope:subscribe',
          towerId: msg.towerId ?? null,
          count: bounded.length,
        });
      } catch (err: any) {
        this.sendJson(client, {
          type: 'subscription:error',
          error: err?.message || 'Scope subscription denied',
        });
      }
    }
  }

  private async subscribeDevice(client: WsClient, deviceId: string) {
    if (!client.user) return;
    if (client.devices.size >= this.maxSubsPerClient && !client.devices.has(deviceId)) {
      this.sendJson(client, {
        type: 'subscription:error',
        deviceId,
        error: `Subscription limit (${this.maxSubsPerClient}) reached`,
      });
      return;
    }
    const ok = await this.sendSnapshotForAuthorizedDevice(client, deviceId);
    if (!ok) return;

    client.devices.add(deviceId);
    let room = this.deviceRooms.get(deviceId);
    if (!room) {
      room = new Set();
      this.deviceRooms.set(deviceId, room);
    }
    room.add(client);
    this.sendJson(client, { type: 'subscription:ack', action: 'subscribe', deviceId });
  }

  private async sendSnapshotForAuthorizedDevice(client: WsClient, deviceId: string): Promise<boolean> {
    if (!client.user) return false;
    try {
      const dev = await this.devicesService.findOne(client.user, deviceId);
      const snap = this.communicationService.getAuthoritativeSnapshot(dev as any);
      const payload: DeviceSnapshotPayload = {
        schemaVersion: REALTIME_SCHEMA_VERSION,
        deviceId: snap.deviceId,
        sessionEpoch: snap.sessionEpoch,
        configGeneration: snap.configGeneration,
        stateRevision: snap.stateRevision,
        persistedRevision: snap.persistedRevision,
        availability: snap.availability,
        connectionStatus: snap.connectionStatus,
        lastSuccessAt: snap.lastSuccessAtMs ? new Date(snap.lastSuccessAtMs).toISOString() : null,
        dataAgeMs: snap.dataAgeMs,
        isStale: snap.isStale,
        registerValues: snap.registers,
        registerValidity: snap.validity,
        persistencePending: snap.persistencePending,
        persistenceError: snap.persistenceError,
      };
      this.sendJson(client, { type: 'device:snapshot', ...payload });
      this.snapshotsSent += 1;
      return true;
    } catch (err: any) {
      this.sendJson(client, {
        type: 'subscription:error',
        deviceId,
        error: err?.message || 'Access denied',
      });
      return false;
    }
  }

  private unsubscribeDevice(client: WsClient, deviceId: string) {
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
    if (!room || room.size === 0) return;

    let batch = this.pendingBatches.get(ev.deviceId);
    if (!batch) {
      batch = {
        deviceId: ev.deviceId,
        sessionEpoch: ev.sessionEpoch,
        configGeneration: ev.configGeneration,
        baseRevision: Math.max(0, ev.stateRevision - 1),
        stateRevision: ev.stateRevision,
        persistedRevision: ev.persistedRevision,
        availability: ev.availability,
        observationAtMs: ev.observationAtMs,
        changedRegisters: { ...ev.changedValues },
        persistenceStatus: ev.persistenceStatus,
        timer: null,
      };
      this.pendingBatches.set(ev.deviceId, batch);
    } else {
      batch.sessionEpoch = ev.sessionEpoch;
      batch.configGeneration = ev.configGeneration;
      batch.stateRevision = ev.stateRevision;
      batch.persistedRevision = ev.persistedRevision;
      batch.availability = ev.availability;
      batch.observationAtMs = ev.observationAtMs;
      batch.persistenceStatus = ev.persistenceStatus;
      Object.assign(batch.changedRegisters, ev.changedValues);
    }

    if (!batch.timer) {
      batch.timer = setTimeout(() => {
        batch!.timer = null;
        this.flushBatch(ev.deviceId);
      }, this.batchWindowMs);
    }
  }

  private flushBatch(deviceId: string) {
    const batch = this.pendingBatches.get(deviceId);
    if (!batch) return;
    this.pendingBatches.delete(deviceId);

    const room = this.deviceRooms.get(deviceId);
    if (!room || room.size === 0) return;

    const payload: DeviceDeltaPayload = {
      schemaVersion: REALTIME_SCHEMA_VERSION,
      deviceId: batch.deviceId,
      sessionEpoch: batch.sessionEpoch,
      configGeneration: batch.configGeneration,
      baseRevision: batch.baseRevision,
      stateRevision: batch.stateRevision,
      persistedRevision: batch.persistedRevision,
      availability: batch.availability,
      observationAt: batch.observationAtMs ? new Date(batch.observationAtMs).toISOString() : null,
      changedRegisters: batch.changedRegisters,
      persistenceStatus: batch.persistenceStatus,
    };

    const encoded = this.encodeTextFrame(JSON.stringify({ type: 'device:delta', ...payload }));
    for (const client of Array.from(room)) {
      if (client.closed || client.tokenExpMs <= Date.now()) {
        this.closeClient(client, 4001, 'Token expired');
        continue;
      }
      if (client.socket.writableLength > this.maxSocketBufferBytes) {
        client.droppedDeltas += 1;
        this.backpressureDrops += 1;
        if (client.droppedDeltas >= this.maxDroppedBeforeDisconnect) {
          this.closeClient(client, 1008, 'Slow client backpressure');
        } else if (client.droppedDeltas === 1) {
          this.resyncsRequested += 1;
          this.sendJson(client, { type: 'device:resync_required', deviceId });
        }
        continue;
      }
      client.droppedDeltas = 0;
      if (client.socket.writable) {
        client.socket.write(encoded);
        this.deltasSent += 1;
      }
    }
  }

  async invalidateUser(userId: string) {
    for (const c of Array.from(this.clients)) {
      if (c.user?.userId === userId) {
        this.closeClient(c, 4001, 'Access revoked');
      }
    }
  }

  invalidateDevice(deviceId: string) {
    const room = this.deviceRooms.get(deviceId);
    if (!room) return;
    for (const c of Array.from(room)) {
      this.unsubscribeDevice(c, deviceId);
      this.sendJson(c, {
        type: 'subscription:error',
        deviceId,
        error: 'Device removed or access revoked',
      });
    }
  }

  private async sweepAndRevalidateClients() {
    const now = Date.now();
    for (const c of Array.from(this.clients)) {
      if (c.closed || !c.user) continue;
      if (c.tokenExpMs <= now) {
        this.authRejections += 1;
        this.closeClient(c, 4001, 'Token expired');
        continue;
      }
      try {
        const u = await this.userRepo.findOne({
          where: { id: c.user.userId, deletedAt: IsNull() },
        });
        if (!u || !u.isEnabled) {
          this.authRejections += 1;
          this.closeClient(c, 4001, 'Account disabled');
          continue;
        }
        for (const devId of Array.from(c.devices)) {
          try {
            await this.devicesService.findOne(c.user, devId);
          } catch {
            this.unsubscribeDevice(c, devId);
            this.sendJson(c, {
              type: 'subscription:error',
              deviceId: devId,
              error: 'Device access revoked',
            });
          }
        }
      } catch {}
    }
  }

  private sendJson(client: WsClient, obj: unknown) {
    if (client.closed || !client.socket.writable) return;
    client.socket.write(this.encodeTextFrame(JSON.stringify(obj)));
  }

  private closeClient(client: WsClient, code: number, reason: string) {
    if (client.closed) return;
    client.closed = true;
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
    return {
      connectedClients: this.clients.size,
      activeDeviceRooms: this.deviceRooms.size,
      pendingDeltaBatches: this.pendingBatches.size,
      snapshotsSent: this.snapshotsSent,
      deltasSent: this.deltasSent,
      resyncsRequested: this.resyncsRequested,
      backpressureDrops: this.backpressureDrops,
      authRejections: this.authRejections,
    };
  }
}
