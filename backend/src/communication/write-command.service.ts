import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { performance } from 'perf_hooks';
import { WriteCommand } from './entities/write-command.entity';

export type WriteCommandState =
  | 'CREATED'
  | 'VALIDATED'
  | 'QUEUED'
  | 'DISPATCHED'
  | 'WAITING_FOR_ACK'
  | 'ACKNOWLEDGED'
  | 'VERIFYING'
  | 'VERIFIED_SUCCESS'
  | 'ACCESS_DENIED'
  | 'INVALID_REGISTER'
  | 'INVALID_VALUE'
  | 'DEVICE_UNAVAILABLE'
  | 'QUEUE_FULL'
  | 'QUEUE_TIMEOUT'
  | 'COMMAND_EXPIRED'
  | 'PUBLISH_FAILED'
  | 'WRITE_ACK_TIMEOUT'
  | 'INVALID_WRITE_ACK'
  | 'DEVICE_REJECTED'
  | 'VERIFICATION_TIMEOUT'
  | 'VERIFICATION_MISMATCH'
  | 'COMMUNICATION_LOST'
  | 'CANCELLED';

export const TERMINAL_WRITE_STATES: ReadonlySet<WriteCommandState> = new Set([
  'VERIFIED_SUCCESS',
  'ACCESS_DENIED',
  'INVALID_REGISTER',
  'INVALID_VALUE',
  'DEVICE_UNAVAILABLE',
  'QUEUE_FULL',
  'QUEUE_TIMEOUT',
  'COMMAND_EXPIRED',
  'PUBLISH_FAILED',
  'WRITE_ACK_TIMEOUT',
  'INVALID_WRITE_ACK',
  'DEVICE_REJECTED',
  'VERIFICATION_TIMEOUT',
  'VERIFICATION_MISMATCH',
  'COMMUNICATION_LOST',
  'CANCELLED',
]);

export interface WriteCommandAuditEntry {
  state: WriteCommandState;
  at: string;
  monotonicMs: number;
  detail?: string;
}

export interface WriteCommandRecord {
  commandId: string;
  idempotencyKey: string | null;
  userId: string | null;
  username: string | null;
  deviceId: string;
  gatewayId: string;
  busId: string;
  slaveId: number;
  registerAddress: number;
  fc?: number;
  configGeneration?: number;
  requestedValue: number;
  previousConfirmedValue: number | null;
  actualObservedValue: number | null;
  expectedStateRevision: number | null;
  state: WriteCommandState;
  stateUncertainty: boolean;
  persistenceStatus: 'not_applicable' | 'pending' | 'persisted' | 'failed';
  persistenceError: string | null;
  stateRevision: number | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  createdAtMs: number;
  dispatchedAtMs: number | null;
  ackAtMs: number | null;
  verificationStartedAtMs: number | null;
  verifiedAtMs: number | null;
  completedAtMs: number | null;
  overallDeadlineMs: number;
  queueDeadlineMs: number;
  auditTrail: WriteCommandAuditEntry[];
}

@Injectable()
export class WriteCommandService {
  private readonly maxRecords = 2000;
  private readonly commands = new Map<string, WriteCommandRecord>();
  private readonly deviceCommandIds = new Map<string, string[]>();
  private readonly idempotencyMap = new Map<string, { commandId: string; expiresAtMs: number }>();
  private readonly persistQueues = new Map<string, Promise<void>>();
  private readonly lastPersistErrors = new Map<string, string>();
  private readonly commandListeners = new Set<(rec: WriteCommandRecord) => void>();
  private readonly idempotencyTtlMs = 60000;

  private readonly queueWaitSamples: number[] = [];
  private readonly writeAckSamples: number[] = [];
  private readonly verificationSamples: number[] = [];
  private readonly totalCompletionSamples: number[] = [];

  constructor(
    @Optional()
    @InjectRepository(WriteCommand)
    private cmdRepo?: Repository<WriteCommand>,
  ) {}

  setRepository(repo: Repository<WriteCommand>) {
    this.cmdRepo = repo;
  }

  onCommandChange(cb: (rec: WriteCommandRecord) => void): () => void {
    this.commandListeners.add(cb);
    return () => {
      this.commandListeners.delete(cb);
    };
  }

  private emitCommandChange(rec: WriteCommandRecord) {
    for (const cb of Array.from(this.commandListeners)) {
      try {
        cb(rec);
      } catch {
        // Isolate listener errors
      }
    }
  }

  private schedulePersist(commandId: string) {
    const repo = this.cmdRepo;
    const rec = this.commands.get(commandId);
    if (!repo || !rec || typeof repo.save !== 'function') return;

    const snapshot: WriteCommand = {
      commandId: rec.commandId,
      idempotencyKey: rec.idempotencyKey,
      userId: rec.userId,
      username: rec.username,
      deviceId: rec.deviceId,
      gatewayId: rec.gatewayId,
      busId: rec.busId,
      slaveId: rec.slaveId,
      registerAddress: rec.registerAddress,
      requestedValue: rec.requestedValue,
      previousConfirmedValue: rec.previousConfirmedValue,
      actualObservedValue: rec.actualObservedValue,
      expectedStateRevision: rec.expectedStateRevision,
      state: rec.state,
      stateUncertainty: rec.stateUncertainty,
      persistenceStatus: rec.persistenceStatus,
      persistenceError: rec.persistenceError,
      stateRevision: rec.stateRevision,
      failureReason: rec.failureReason,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      completedAt: rec.completedAt,
      idempotencyExpiresAt: rec.idempotencyKey
        ? new Date(Date.now() + this.idempotencyTtlMs).toISOString()
        : null,
      auditTrail: rec.auditTrail.map((a) => ({ ...a })),
    };

    const prev = this.persistQueues.get(commandId) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            await repo.save(snapshot);
            this.lastPersistErrors.delete(commandId);
            return;
          } catch (err: any) {
            const msg = String(err?.message || 'Persist failed');
            if (msg.includes('SQLITE_BUSY') && attempt < 2) {
              await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
              continue;
            }
            this.lastPersistErrors.set(commandId, msg);
            return;
          }
        }
      });
    const tail = next.catch(() => undefined);
    this.persistQueues.set(commandId, tail);
    void tail.finally(() => {
      if (this.persistQueues.get(commandId) === tail) {
        this.persistQueues.delete(commandId);
      }
    });
  }

  async flushPersistence(): Promise<void> {
    await Promise.all(Array.from(this.persistQueues.values()));
  }

  async ensurePreDispatchPersisted(commandId: string): Promise<boolean> {
    const repo = this.cmdRepo;
    if (!repo || typeof repo.save !== 'function') {
      return true;
    }
    const pending = this.persistQueues.get(commandId);
    if (pending) {
      await pending;
    }
    if (this.lastPersistErrors.has(commandId)) {
      return false;
    }
    return true;
  }

  async hydrateFromDatabase(): Promise<{ restored: number; interrupted: number }> {
    const repo = this.cmdRepo;
    if (!repo || typeof repo.find !== 'function') {
      return { restored: 0, interrupted: 0 };
    }
    let rows: WriteCommand[] = [];
    try {
      rows = await repo.find({ order: { createdAt: 'DESC' }, take: 500 });
    } catch {
      return { restored: 0, interrupted: 0 };
    }
    const nowWall = Date.now();
    const nowMono = performance.now();
    let restored = 0;
    let interrupted = 0;

    // Load oldest -> newest so deviceCommandIds preserves chronological order
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i];
      const rec: WriteCommandRecord = {
        commandId: row.commandId,
        idempotencyKey: row.idempotencyKey ?? null,
        userId: row.userId ?? null,
        username: row.username ?? null,
        deviceId: row.deviceId,
        gatewayId: row.gatewayId,
        busId: row.busId,
        slaveId: Number(row.slaveId),
        registerAddress: Number(row.registerAddress),
        requestedValue: Number(row.requestedValue),
        previousConfirmedValue: row.previousConfirmedValue ?? null,
        actualObservedValue: row.actualObservedValue ?? null,
        expectedStateRevision: row.expectedStateRevision ?? null,
        state: row.state as WriteCommandState,
        stateUncertainty: Boolean(row.stateUncertainty),
        persistenceStatus: (row.persistenceStatus as any) || 'not_applicable',
        persistenceError: row.persistenceError ?? null,
        stateRevision: row.stateRevision ?? null,
        failureReason: row.failureReason ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        completedAt: row.completedAt ?? null,
        createdAtMs: nowMono,
        dispatchedAtMs: null,
        ackAtMs: null,
        verificationStartedAtMs: null,
        verifiedAtMs: null,
        completedAtMs: row.completedAt ? nowMono : null,
        overallDeadlineMs: nowMono,
        queueDeadlineMs: nowMono,
        auditTrail: Array.isArray(row.auditTrail)
          ? row.auditTrail.map((a) => ({
              state: a.state as WriteCommandState,
              at: a.at,
              monotonicMs: a.monotonicMs,
              ...(a.detail ? { detail: a.detail } : {}),
            }))
          : [],
      };
      this.commands.set(rec.commandId, rec);
      const list = this.deviceCommandIds.get(rec.deviceId) ?? [];
      if (!list.includes(rec.commandId)) {
        list.push(rec.commandId);
        if (list.length > 100) list.shift();
        this.deviceCommandIds.set(rec.deviceId, list);
      }

      if (rec.idempotencyKey && row.idempotencyExpiresAt) {
        const expWall = Date.parse(row.idempotencyExpiresAt);
        if (Number.isFinite(expWall) && expWall > nowWall) {
          const scopedKey = `${rec.deviceId}:${rec.registerAddress}:${rec.idempotencyKey}`;
          this.idempotencyMap.set(scopedKey, {
            commandId: rec.commandId,
            expiresAtMs: nowMono + (expWall - nowWall),
          });
        }
      }

      if (!TERMINAL_WRITE_STATES.has(rec.state)) {
        this.transition(
          rec.commandId,
          'COMMUNICATION_LOST',
          'Interrupted by server restart; physical state uncertain (recovered without replay)',
          {
            stateUncertainty: true,
            failureReason: 'Interrupted by server restart; physical state uncertain',
          },
        );
        interrupted += 1;
      }
      restored += 1;
    }

    await this.flushPersistence();
    return { restored, interrupted };
  }

  createCommand(params: {
    userId?: string | null;
    username?: string | null;
    deviceId: string;
    gatewayId: string;
    busId: string;
    slaveId: number;
    registerAddress: number;
    fc?: number;
    configGeneration?: number;
    requestedValue: number;
    previousConfirmedValue?: number | null;
    expectedStateRevision?: number | null;
    idempotencyKey?: string | null;
    queueTimeoutMs?: number;
    overallTimeoutMs?: number;
  }): { record: WriteCommandRecord; deduplicated: boolean } {
    const nowMonotonic = performance.now();
    const idemKey = params.idempotencyKey?.trim() || null;
    const fc = params.fc ?? 6;
    const configGen = params.configGeneration ?? 1;
    if (idemKey) {
      const scopedKey = `${params.deviceId}:${params.registerAddress}:${idemKey}`;
      const existingEntry = this.idempotencyMap.get(scopedKey);
      if (existingEntry && existingEntry.expiresAtMs > nowMonotonic) {
        const existingRec = this.commands.get(existingEntry.commandId);
        if (existingRec) {
          if (
            existingRec.requestedValue !== params.requestedValue ||
            (existingRec.userId ?? null) !== (params.userId ?? null) ||
            (existingRec.fc ?? 6) !== fc ||
            (existingRec.configGeneration ?? 1) !== configGen
          ) {
            throw new ConflictException(
              `Idempotency key "${idemKey}" already used with a different requestedValue or operation scope`,
            );
          }
          return { record: existingRec, deduplicated: true };
        }
      }
    }

    const nowIso = new Date().toISOString();
    const commandId = randomUUID();
    const overallTimeout = Math.max(20, params.overallTimeoutMs ?? 15000);
    const queueTimeout = Math.min(overallTimeout, Math.max(20, params.queueTimeoutMs ?? 5000));

    const record: WriteCommandRecord = {
      commandId,
      idempotencyKey: idemKey,
      userId: params.userId ?? null,
      username: params.username ?? null,
      deviceId: params.deviceId,
      gatewayId: params.gatewayId,
      busId: params.busId,
      slaveId: params.slaveId,
      registerAddress: params.registerAddress,
      fc,
      configGeneration: configGen,
      requestedValue: params.requestedValue,
      previousConfirmedValue: params.previousConfirmedValue ?? null,
      actualObservedValue: null,
      expectedStateRevision: params.expectedStateRevision ?? null,
      state: 'CREATED',
      stateUncertainty: false,
      persistenceStatus: 'not_applicable',
      persistenceError: null,
      stateRevision: null,
      failureReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: null,
      createdAtMs: nowMonotonic,
      dispatchedAtMs: null,
      ackAtMs: null,
      verificationStartedAtMs: null,
      verifiedAtMs: null,
      completedAtMs: null,
      overallDeadlineMs: nowMonotonic + overallTimeout,
      queueDeadlineMs: nowMonotonic + queueTimeout,
      auditTrail: [{ state: 'CREATED', at: nowIso, monotonicMs: nowMonotonic }],
    };

    if (this.commands.size >= this.maxRecords) {
      const oldestKey = this.commands.keys().next().value;
      if (oldestKey) this.commands.delete(oldestKey);
    }
    this.commands.set(commandId, record);

    const list = this.deviceCommandIds.get(params.deviceId) ?? [];
    list.push(commandId);
    if (list.length > 100) list.shift();
    this.deviceCommandIds.set(params.deviceId, list);

    if (idemKey) {
      const scopedKey = `${params.deviceId}:${params.registerAddress}:${idemKey}`;
      this.idempotencyMap.set(scopedKey, {
        commandId,
        expiresAtMs: nowMonotonic + this.idempotencyTtlMs,
      });
    }

    this.schedulePersist(commandId);
    this.emitCommandChange(record);
    return { record, deduplicated: false };
  }

  transition(
    commandId: string,
    nextState: WriteCommandState,
    detail?: string,
    opts?: {
      actualObservedValue?: number | null;
      stateUncertainty?: boolean;
      failureReason?: string | null;
      stateRevision?: number | null;
    },
  ): WriteCommandRecord | null {
    const rec = this.commands.get(commandId);
    if (!rec) return null;
    // Enforce single terminal result
    if (TERMINAL_WRITE_STATES.has(rec.state)) {
      return rec;
    }

    const nowMonotonic = performance.now();
    const nowIso = new Date().toISOString();
    rec.state = nextState;
    rec.updatedAt = nowIso;

    if (opts?.actualObservedValue !== undefined) {
      rec.actualObservedValue = opts.actualObservedValue;
    }
    if (opts?.stateUncertainty !== undefined) {
      rec.stateUncertainty = opts.stateUncertainty;
    }
    if (opts?.failureReason !== undefined) {
      rec.failureReason = opts.failureReason;
    }
    if (opts?.stateRevision !== undefined) {
      rec.stateRevision = opts.stateRevision;
    }

    if (nextState === 'DISPATCHED') {
      rec.dispatchedAtMs = nowMonotonic;
      this.pushSample(this.queueWaitSamples, nowMonotonic - rec.createdAtMs);
    } else if (nextState === 'ACKNOWLEDGED') {
      rec.ackAtMs = nowMonotonic;
      if (rec.dispatchedAtMs !== null) {
        this.pushSample(this.writeAckSamples, nowMonotonic - rec.dispatchedAtMs);
      }
    } else if (nextState === 'VERIFYING') {
      rec.verificationStartedAtMs = nowMonotonic;
    }

    if (TERMINAL_WRITE_STATES.has(nextState)) {
      rec.completedAt = nowIso;
      rec.completedAtMs = nowMonotonic;
      if (nextState === 'VERIFIED_SUCCESS') {
        rec.verifiedAtMs = nowMonotonic;
        rec.stateUncertainty = false;
        if (rec.verificationStartedAtMs !== null) {
          this.pushSample(this.verificationSamples, nowMonotonic - rec.verificationStartedAtMs);
        }
      }
      this.pushSample(this.totalCompletionSamples, nowMonotonic - rec.createdAtMs);
    }

    rec.auditTrail.push({
      state: nextState,
      at: nowIso,
      monotonicMs: nowMonotonic,
      ...(detail ? { detail } : {}),
    });

    this.schedulePersist(commandId);
    this.emitCommandChange(rec);
    return rec;
  }

  markPersistenceResult(
    commandId: string,
    status: 'pending' | 'persisted' | 'failed',
    errorMessage?: string | null,
    stateRevision?: number | null,
  ): void {
    const rec = this.commands.get(commandId);
    if (!rec) return;
    rec.persistenceStatus = status;
    rec.persistenceError = errorMessage ?? null;
    if (stateRevision !== undefined && stateRevision !== null) {
      rec.stateRevision = stateRevision;
    }
    rec.updatedAt = new Date().toISOString();
    this.schedulePersist(commandId);
  }

  isExpired(commandId: string): boolean {
    const rec = this.commands.get(commandId);
    if (!rec) return true;
    return performance.now() > rec.overallDeadlineMs;
  }

  getCommand(commandId: string): WriteCommandRecord | null {
    return this.commands.get(commandId) ?? null;
  }

  getDeviceCommands(deviceId: string, limit = 25): WriteCommandRecord[] {
    const ids = this.deviceCommandIds.get(deviceId) ?? [];
    const out: WriteCommandRecord[] = [];
    for (let i = ids.length - 1; i >= 0 && out.length < limit; i -= 1) {
      const rec = this.commands.get(ids[i]);
      if (rec) out.push(rec);
    }
    return out;
  }

  recoverInterruptedOnRestart(): number {
    let count = 0;
    for (const rec of this.commands.values()) {
      if (!TERMINAL_WRITE_STATES.has(rec.state)) {
        this.transition(
          rec.commandId,
          'COMMUNICATION_LOST',
          'Interrupted by server restart or disconnect; physical state uncertain',
          {
            stateUncertainty: true,
            failureReason: 'Interrupted by server restart; physical state uncertain',
          },
        );
        count += 1;
      }
    }
    return count;
  }

  getLatencySummary() {
    const pct = (arr: number[], p: number) => {
      if (arr.length === 0) return 0;
      const sorted = [...arr].sort((a, b) => a - b);
      const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
      return Number(sorted[idx].toFixed(2));
    };
    const stats = (arr: number[]) => ({
      count: arr.length,
      p50Ms: pct(arr, 50),
      p95Ms: pct(arr, 95),
      p99Ms: pct(arr, 99),
    });
    return {
      queueWait: stats(this.queueWaitSamples),
      writeAck: stats(this.writeAckSamples),
      verification: stats(this.verificationSamples),
      totalCompletion: stats(this.totalCompletionSamples),
    };
  }

  private pushSample(arr: number[], valueMs: number) {
    arr.push(Math.max(0, valueMs));
    if (arr.length > 500) arr.shift();
  }
}
