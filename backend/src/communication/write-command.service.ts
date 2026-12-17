import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { performance } from 'perf_hooks';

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

  private readonly queueWaitSamples: number[] = [];
  private readonly writeAckSamples: number[] = [];
  private readonly verificationSamples: number[] = [];
  private readonly totalCompletionSamples: number[] = [];

  createCommand(params: {
    userId?: string | null;
    username?: string | null;
    deviceId: string;
    gatewayId: string;
    busId: string;
    slaveId: number;
    registerAddress: number;
    requestedValue: number;
    previousConfirmedValue?: number | null;
    expectedStateRevision?: number | null;
    idempotencyKey?: string | null;
    queueTimeoutMs?: number;
    overallTimeoutMs?: number;
  }): { record: WriteCommandRecord; deduplicated: boolean } {
    const nowMonotonic = performance.now();
    const idemKey = params.idempotencyKey?.trim() || null;
    if (idemKey) {
      const scopedKey = `${params.deviceId}:${params.registerAddress}:${idemKey}`;
      const existingEntry = this.idempotencyMap.get(scopedKey);
      if (existingEntry && existingEntry.expiresAtMs > nowMonotonic) {
        const existingRec = this.commands.get(existingEntry.commandId);
        if (existingRec) {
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
        expiresAtMs: nowMonotonic + 60000,
      });
    }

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
