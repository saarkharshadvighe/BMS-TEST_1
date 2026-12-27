import {
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThan, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { TankHistory } from './entities/tank-history.entity';
import { AdminRegisterHistory } from './entities/admin-register-history.entity';
import { SensorAnomalyEvent } from './entities/sensor-anomaly-event.entity';
import { SensorLearningProfile } from './entities/sensor-learning-profile.entity';
import { Device } from './entities/device.entity';
import { CommunicationService } from '../communication/communication.service';
import { ValidationDecision } from '../communication/sensor-validator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import {
  formatIstDateTime12h,
  getIstDayStartUtc,
  getIstMinuteBucket,
  toIstShiftedDate,
} from '../common/utils/ist-time';

interface PendingHistoryRow {
  id: string;
  tankId: string;
  deviceId: string;
  sensorSlot: number;
  observedAtUtc: Date;
  minuteBucket: string;
  waterLevelPct: number;
  waterLevelCm: number | null;
  estimatedLiters: number | null;
  value1: number;
  quality: string;
  observationSeq: number;
  profileVersion: string;
}

interface PendingAnomalyRow {
  tankId: string;
  deviceId: string;
  sensorSlot: number;
  detectedAtUtc: Date;
  anomalyType: string;
  severity: string;
  rawValue1: number | null;
  rawPct: number | null;
  acceptedPct: number | null;
  reason: string | null;
  observationSeq: number;
}

interface PendingAdminRegisterRow {
  id: string;
  deviceId: string;
  tankId: string;
  sensorSlot: number;
  observedAtUtc: Date;
  value1: number | null;
  fault: number | null;
  connect: number | null;
  distanceCm: number | null;
  waterLevelCm: number | null;
  waterLevelPct: number | null;
  isValid: boolean;
  quality: string;
  rejectionReason: string | null;
  observationSeq: number;
}

@Injectable()
export class TankHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly historyByBucket = new Map<string, PendingHistoryRow>();
  private anomalyQueue: PendingAnomalyRow[] = [];
  private adminRegisterQueue: PendingAdminRegisterRow[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private retentionTimer: NodeJS.Timeout | null = null;
  private midnightTimer: NodeJS.Timeout | null = null;
  private unsubValidation: (() => void) | null = null;
  private flushing = false;
  private cleaningRetention = false;

  constructor(
    @InjectRepository(TankHistory)
    private readonly historyRepo: Repository<TankHistory>,
    @InjectRepository(SensorAnomalyEvent)
    private readonly anomalyRepo: Repository<SensorAnomalyEvent>,
    @InjectRepository(SensorLearningProfile)
    private readonly profileRepo: Repository<SensorLearningProfile>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    private readonly commService: CommunicationService,
    @Optional()
    @InjectRepository(AdminRegisterHistory)
    private readonly adminHistoryRepo?: Repository<AdminRegisterHistory>,
    @Optional()
    private readonly auditLogsService?: AuditLogsService,
  ) {}

  async onModuleInit() {
    await this.restoreLearningProfiles().catch(() => {});
    this.unsubValidation = this.commService.stateStore.onSensorValidation((ev) => {
      this.enqueueValidationEvent(ev.deviceId, ev.tankId, ev.sensorSlot, ev.decision);
      this.persistLearningSnapshot(ev.deviceId, ev.sensorSlot).catch(() => {});
    });

    this.flushTimer = setInterval(() => {
      this.flushBatches().catch(() => {});
    }, 500);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();

    // Automatic history deletion is disabled by default to preserve all historical data.
    // Opt-in only when ENABLE_HISTORY_RETENTION === 'true'.
    if (process.env.ENABLE_HISTORY_RETENTION === 'true') {
      this.cleanupTwoDayRetention().catch(() => {});
      this.retentionTimer = setInterval(() => {
        this.cleanupTwoDayRetention().catch(() => {});
      }, 15 * 60 * 1000);
      if (typeof this.retentionTimer.unref === 'function') this.retentionTimer.unref();

      this.scheduleNextIstMidnightCleanup();
    }
  }

  async onModuleDestroy() {
    if (this.unsubValidation) {
      this.unsubValidation();
      this.unsubValidation = null;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retentionTimer) {
      clearInterval(this.retentionTimer);
      this.retentionTimer = null;
    }
    if (this.midnightTimer) {
      clearTimeout(this.midnightTimer);
      this.midnightTimer = null;
    }
    await this.flushBatches();
  }

  private scheduleNextIstMidnightCleanup() {
    if (this.midnightTimer) clearTimeout(this.midnightTimer);
    const now = new Date();
    const tomorrowIstMidnightUtc = getIstDayStartUtc(now, -1);
    const delayMs = Math.max(1000, tomorrowIstMidnightUtc.getTime() - now.getTime() + 1000);
    this.midnightTimer = setTimeout(() => {
      this.cleanupTwoDayRetention().catch(() => {});
      this.scheduleNextIstMidnightCleanup();
    }, delayMs);
    if (typeof this.midnightTimer.unref === 'function') this.midnightTimer.unref();
  }

  async restoreLearningProfiles(): Promise<void> {
    const rows = await this.profileRepo.find();
    for (const r of rows) {
      let parsed: any = null;
      if (r.profileJson) {
        try {
          parsed = JSON.parse(r.profileJson);
        } catch {}
      }
      this.commService.stateStore.sensorValidator.restoreLearningProfile(
        {
          gatewayId: r.gatewayId,
          deviceId: r.deviceId,
          sensorSlot: r.sensorSlot,
          tankId: r.tankId,
        },
        {
          learningState: r.learningState as any,
          relearningRequired: r.relearningRequired,
          learnedProfile: parsed,
          offlineSinceMs: r.offlineSinceUtc ? r.offlineSinceUtc.getTime() : null,
          learningStartedAtMs: r.learningStartedAtUtc ? r.learningStartedAtUtc.getTime() : null,
          learningCompletedAtMs: r.learningCompletedAtUtc ? r.learningCompletedAtUtc.getTime() : null,
          profileVersion: r.profileVersion,
        },
      );
    }
  }

  async persistLearningSnapshot(deviceId: string, sensorSlot: number): Promise<void> {
    const all = this.commService.stateStore.sensorValidator.getAllLearningSnapshots();
    const snap = all.find(
      (s) => s.identity.deviceId === deviceId && s.identity.sensorSlot === sensorSlot,
    );
    if (!snap) return;

    await this.profileRepo.query(
      `INSERT INTO "sensor_learning_profiles" (
        "id", "gateway_id", "device_id", "sensor_slot", "tank_id",
        "learning_state", "relearning_required", "learning_started_at_utc",
        "learning_completed_at_utc", "offline_since_utc", "profile_version",
        "profile_json", "updated_at_utc"
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT("gateway_id", "device_id", "sensor_slot", "tank_id") DO UPDATE SET
        "learning_state" = excluded."learning_state",
        "relearning_required" = excluded."relearning_required",
        "learning_started_at_utc" = excluded."learning_started_at_utc",
        "learning_completed_at_utc" = excluded."learning_completed_at_utc",
        "offline_since_utc" = excluded."offline_since_utc",
        "profile_version" = excluded."profile_version",
        "profile_json" = excluded."profile_json",
        "updated_at_utc" = datetime('now')`,
      [
        uuidv4(),
        snap.identity.gatewayId,
        snap.identity.deviceId,
        snap.identity.sensorSlot,
        snap.identity.tankId,
        snap.learningState,
        snap.relearningRequired ? 1 : 0,
        snap.learningStartedAtMs ? new Date(snap.learningStartedAtMs).toISOString() : null,
        snap.learningCompletedAtMs ? new Date(snap.learningCompletedAtMs).toISOString() : null,
        snap.offlineSinceMs ? new Date(snap.offlineSinceMs).toISOString() : null,
        snap.learnedProfile?.profileVersion ?? 1,
        snap.learnedProfile ? JSON.stringify(snap.learnedProfile) : null,
      ],
    );
  }

  enqueueValidationEvent(
    deviceId: string,
    tankId: string,
    sensorSlot: number,
    decision: ValidationDecision,
  ) {
    if (decision.accepted && decision.lastKnownGood) {
      const lkg = decision.lastKnownGood;
      const minuteBucket = getIstMinuteBucket(lkg.acceptedAtMs);
      const key = `${tankId}::${minuteBucket}`;
      // Store at most one qualified fresh observation per tank per IST calendar minute (latest wins)
      this.historyByBucket.set(key, {
        id: uuidv4(),
        tankId,
        deviceId,
        sensorSlot,
        observedAtUtc: new Date(lkg.acceptedAtMs),
        minuteBucket,
        waterLevelPct: lkg.waterLevelPct,
        waterLevelCm: lkg.waterLevelCm,
        estimatedLiters: null,
        value1: lkg.value1,
        quality: decision.quality,
        observationSeq: lkg.observationSeq,
        profileVersion: `saark-wlm-std@v${decision.profileVersion}`,
      });
    } else if (!decision.accepted && decision.anomalyType) {
      const cand = decision.latestCandidate;
      this.anomalyQueue.push({
        tankId,
        deviceId,
        sensorSlot,
        detectedAtUtc: new Date(cand.timestampMs),
        anomalyType: decision.anomalyType,
        severity: decision.quality === 'SENSOR_FAULT' ? 'CRITICAL' : 'SUSPECTED',
        rawValue1: cand.value1,
        rawPct: cand.waterLevelPct,
        acceptedPct: decision.lastKnownGood?.waterLevelPct ?? null,
        reason: decision.reasons.join('; ') || null,
        observationSeq: cand.observationSeq,
      });
    }

    const cand = decision.latestCandidate;
    if (this.adminHistoryRepo && cand) {
      this.adminRegisterQueue.push({
        id: uuidv4(),
        deviceId,
        tankId,
        sensorSlot,
        observedAtUtc: new Date(cand.timestampMs),
        value1: cand.value1 ?? null,
        fault: cand.fault ?? null,
        connect: cand.connect ?? null,
        distanceCm: cand.distanceCm ?? null,
        waterLevelCm: cand.waterLevelCm ?? null,
        waterLevelPct: cand.waterLevelPct ?? null,
        isValid: Boolean(decision.accepted),
        quality: decision.quality || (decision.accepted ? 'VALID' : 'INVALID'),
        rejectionReason: decision.accepted
          ? null
          : decision.reasons.join('; ') || decision.anomalyType || 'Rejected',
        observationSeq: cand.observationSeq ?? 0,
      });
    }

    if (
      this.historyByBucket.size +
        this.anomalyQueue.length +
        this.adminRegisterQueue.length >=
      50
    ) {
      this.flushBatches().catch(() => {});
    }
  }

  async flushBatches(): Promise<void> {
    if (this.flushing) return;
    if (
      this.historyByBucket.size === 0 &&
      this.anomalyQueue.length === 0 &&
      this.adminRegisterQueue.length === 0
    ) {
      return;
    }
    this.flushing = true;
    try {
      if (this.historyByBucket.size > 0) {
        const batch = Array.from(this.historyByBucket.values()).slice(0, 200);
        for (const row of batch) {
          this.historyByBucket.delete(`${row.tankId}::${row.minuteBucket}`);
        }
        for (const row of batch) {
          await this.historyRepo.query(
            `INSERT INTO "tank_history" (
              "id", "tank_id", "device_id", "sensor_slot", "observed_at_utc", "minute_bucket",
              "water_level_pct", "water_level_cm", "estimated_liters", "value1", "quality",
              "observation_seq", "profile_version"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT("tank_id", "minute_bucket") DO UPDATE SET
              "observed_at_utc" = excluded."observed_at_utc",
              "water_level_pct" = excluded."water_level_pct",
              "water_level_cm" = excluded."water_level_cm",
              "estimated_liters" = excluded."estimated_liters",
              "value1" = excluded."value1",
              "quality" = excluded."quality",
              "observation_seq" = excluded."observation_seq",
              "profile_version" = excluded."profile_version"
            WHERE excluded."observation_seq" >= "tank_history"."observation_seq"`,
            [
              row.id,
              row.tankId,
              row.deviceId,
              row.sensorSlot,
              row.observedAtUtc.toISOString(),
              row.minuteBucket,
              row.waterLevelPct,
              row.waterLevelCm,
              row.estimatedLiters,
              row.value1,
              row.quality,
              row.observationSeq,
              row.profileVersion,
            ],
          );
        }
      }
      if (this.anomalyQueue.length > 0) {
        const batch = this.anomalyQueue.splice(0, 200);
        await this.anomalyRepo.insert(batch);
      }
      if (this.adminRegisterQueue.length > 0 && this.adminHistoryRepo) {
        const batch = this.adminRegisterQueue.splice(0, 200);
        await this.adminHistoryRepo.insert(batch);
      }
    } finally {
      this.flushing = false;
    }
  }

  /**
   * Two-calendar-day IST retention: keeps Today and Yesterday in Asia/Kolkata.
   * Deletes only TankHistory rows older than Yesterday 00:00:00 IST.
   * Never deletes learning profiles, LKG, tank metadata, or anomaly events.
   */
  async cleanupTwoDayRetention(nowUtc = new Date()): Promise<{ deleted: number; cutoffUtc: string }> {
    if (this.cleaningRetention) {
      return { deleted: 0, cutoffUtc: getIstDayStartUtc(nowUtc, 1).toISOString() };
    }
    this.cleaningRetention = true;
    try {
      const cutoffIso = getIstDayStartUtc(nowUtc, 1).toISOString();
      await this.historyRepo.query(
        `DELETE FROM "tank_history" WHERE "observed_at_utc" < ?`,
        [cutoffIso],
      );
      const countRes = await this.historyRepo.query(
        `SELECT changes() AS cnt`,
      );
      const deleted = Number(countRes?.[0]?.cnt ?? 0);
      return { deleted, cutoffUtc: cutoffIso };
    } finally {
      this.cleaningRetention = false;
    }
  }

  async getTankHistory(
    deviceId: string,
    sensorSlot: number,
    opts: { range?: string; from?: string; to?: string; maxPoints?: number },
  ) {
    await this.flushBatches();
    const now = new Date();
    const yesterdayStartUtc = getIstDayStartUtc(now, 1);
    const todayStartUtc = getIstDayStartUtc(now, 0);
    let start: Date;
    let end = now;

    switch (opts.range) {
      case '1h':
        start = new Date(now.getTime() - 3600 * 1000);
        break;
      case '6h':
        start = new Date(now.getTime() - 6 * 3600 * 1000);
        break;
      case '12h':
        start = new Date(now.getTime() - 12 * 3600 * 1000);
        break;
      case '24h':
        start = new Date(now.getTime() - 24 * 3600 * 1000);
        break;
      case 'today':
        start = todayStartUtc;
        break;
      case 'yesterday':
        start = yesterdayStartUtc;
        end = new Date(todayStartUtc.getTime() - 1);
        break;
      case 'available':
        start = new Date(0);
        break;
      case 'custom': {
        start = opts.from ? new Date(opts.from) : new Date(0);
        end = opts.to ? new Date(opts.to) : now;
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
          throw new BadRequestException('Invalid custom date range');
        }
        break;
      }
      default:
        start = new Date(now.getTime() - 24 * 3600 * 1000);
    }

    const rows = await this.historyRepo
      .createQueryBuilder('h')
      .where('h.device_id = :deviceId', { deviceId })
      .andWhere('h.sensor_slot = :sensorSlot', { sensorSlot })
      .andWhere('julianday(h.observed_at_utc) >= julianday(:startIso)', {
        startIso: start.toISOString(),
      })
      .andWhere('julianday(h.observed_at_utc) <= julianday(:endIso)', {
        endIso: end.toISOString(),
      })
      .orderBy('julianday(h.observed_at_utc)', 'ASC')
      .take(3000)
      .getMany();

    const maxPoints = Math.min(2000, Math.max(20, Number(opts.maxPoints || 240)));
    const dev = await this.deviceRepo.findOne({ where: { id: deviceId } });
    const slotCfg = Array.isArray((dev as any)?.sensorSlots)
      ? (dev as any).sensorSlots.find((s: any) => Number(s.slotNumber) === sensorSlot)
      : null;
    const cap = Number(slotCfg?.capacityLiters) > 0 ? Number(slotCfg.capacityLiters) : null;

    let minPct: number | null = null;
    let maxPct: number | null = null;
    let sumPct = 0;
    for (const r of rows) {
      if (minPct === null || r.waterLevelPct < minPct) minPct = r.waterLevelPct;
      if (maxPct === null || r.waterLevelPct > maxPct) maxPct = r.waterLevelPct;
      sumPct += r.waterLevelPct;
    }

    let sampled = rows;
    if (rows.length > maxPoints) {
      const step = rows.length / maxPoints;
      sampled = [];
      for (let i = 0; i < maxPoints; i++) {
        sampled.push(rows[Math.min(rows.length - 1, Math.floor(i * step))]);
      }
      sampled[sampled.length - 1] = rows[rows.length - 1];
    }

    const points = sampled.map((r) => ({
      timestamp: r.observedAtUtc.toISOString(),
      timestampIst: formatIstDateTime12h(r.observedAtUtc),
      minuteBucket: r.minuteBucket,
      waterLevelPct: r.waterLevelPct,
      waterLevelCm: r.waterLevelCm,
      estimatedLiters: cap !== null ? Math.round((cap * r.waterLevelPct) / 100) : r.estimatedLiters,
      value1: r.value1,
      quality: r.quality,
    }));

    return {
      deviceId,
      sensorSlot,
      tankId: slotCfg?.tankId || `${deviceId}::slot${sensorSlot}`,
      tankName: slotCfg?.tankName || `Tank ${sensorSlot}`,
      range: opts.range || '24h',
      retainedFromIst: formatIstDateTime12h(yesterdayStartUtc),
      from: start.toISOString(),
      to: end.toISOString(),
      sampleCount: rows.length,
      minPct,
      maxPct,
      avgPct: rows.length > 0 ? Number((sumPct / rows.length).toFixed(2)) : null,
      points,
    };
  }

  async getSensorAnomalies(deviceId: string, sensorSlot: number, limit = 50) {
    await this.flushBatches();
    const rows = await this.anomalyRepo.find({
      where: { deviceId, sensorSlot },
      order: { detectedAtUtc: 'DESC' },
      take: Math.min(200, Math.max(1, limit)),
    });
    return rows.map((r) => ({
      ...r,
      detectedAtIst: formatIstDateTime12h(r.detectedAtUtc),
    }));
  }

  private buildAdminHistoryFilterQuery(opts: {
    deviceId?: string;
    sensorSlot?: number;
    validity?: 'all' | 'valid' | 'invalid';
    from?: string;
    to?: string;
    search?: string;
  }) {
    if (!this.adminHistoryRepo) {
      throw new BadRequestException('Admin register history repository unavailable');
    }
    const qb = this.adminHistoryRepo.createQueryBuilder('h');
    if (opts.deviceId && opts.deviceId.trim()) {
      qb.andWhere('h.device_id = :deviceId', { deviceId: opts.deviceId.trim() });
    }
    if (
      opts.sensorSlot !== undefined &&
      Number.isInteger(opts.sensorSlot) &&
      opts.sensorSlot >= 1 &&
      opts.sensorSlot <= 8
    ) {
      qb.andWhere('h.sensor_slot = :sensorSlot', { sensorSlot: opts.sensorSlot });
    }
    if (opts.validity === 'valid') {
      qb.andWhere('h.is_valid = 1');
    } else if (opts.validity === 'invalid') {
      qb.andWhere('h.is_valid = 0');
    }
    if (opts.from && opts.from.trim()) {
      const fromDt = new Date(opts.from.trim());
      if (Number.isNaN(fromDt.getTime())) {
        throw new BadRequestException('Invalid "from" timestamp');
      }
      qb.andWhere('julianday(h.observed_at_utc) >= julianday(:fromIso)', {
        fromIso: fromDt.toISOString(),
      });
    }
    if (opts.to && opts.to.trim()) {
      const toDt = new Date(opts.to.trim());
      if (Number.isNaN(toDt.getTime())) {
        throw new BadRequestException('Invalid "to" timestamp');
      }
      qb.andWhere('julianday(h.observed_at_utc) <= julianday(:toIso)', {
        toIso: toDt.toISOString(),
      });
    }
    if (opts.search && opts.search.trim()) {
      const q = `%${opts.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(h.quality) LIKE :q OR LOWER(COALESCE(h.rejection_reason, \'\')) LIKE :q)',
        { q },
      );
    }
    return qb;
  }

  async getAdminRegisterHistory(opts: {
    deviceId?: string;
    sensorSlot?: number;
    validity?: 'all' | 'valid' | 'invalid';
    from?: string;
    to?: string;
    search?: string;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
    page?: number;
    limit?: number;
  }) {
    await this.flushBatches();
    const page = Math.max(1, Number(opts.page || 1));
    const limit = Math.min(200, Math.max(10, Number(opts.limit || 50)));
    const sortDir = opts.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const sortColumnMap: Record<string, string> = {
      observedAtUtc: 'julianday(h.observed_at_utc)',
      deviceId: 'h.device_id',
      sensorSlot: 'h.sensor_slot',
      value1: 'h.value1',
      waterLevelPct: 'h.water_level_pct',
      waterLevelCm: 'h.water_level_cm',
      distanceCm: 'h.distance_cm',
      quality: 'h.quality',
      isValid: 'h.is_valid',
    };
    const sortExpr = sortColumnMap[opts.sortBy || 'observedAtUtc'] || 'julianday(h.observed_at_utc)';

    const qb = this.buildAdminHistoryFilterQuery(opts);
    const total = await qb.getCount();
    const rows = await qb
      .orderBy(sortExpr, sortDir)
      .addOrderBy('h.observation_seq', sortDir)
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    const devices = await this.deviceRepo.find();
    const deviceMap = new Map(devices.map((d) => [d.id, d]));

    const items = rows.map((r) => {
      const dev = deviceMap.get(r.deviceId);
      const baseAddr = 151 + (r.sensorSlot - 1) * 10;
      const slots = Array.isArray((dev as any)?.sensorSlots) ? (dev as any).sensorSlots : [];
      const slotCfg = slots.find((s: any) => Number(s.slotNumber) === r.sensorSlot);
      return {
        id: r.id,
        deviceId: r.deviceId,
        deviceName: dev?.name || r.deviceId,
        slaveId: dev?.slaveAddress || '-',
        macAddress: dev?.macAddress || '-',
        tankId: r.tankId,
        tankName: slotCfg?.tankName || `Tank ${r.sensorSlot}`,
        sensorSlot: r.sensorSlot,
        observedAtUtc: r.observedAtUtc.toISOString(),
        observedAtIst: formatIstDateTime12h(r.observedAtUtc),
        registers: {
          value1Addr: baseAddr,
          faultAddr: baseAddr + 1,
          connectAddr: baseAddr + 2,
          distanceAddr: baseAddr + 3,
          waterLevelCmAddr: baseAddr + 4,
          waterLevelPctAddr: baseAddr + 5,
        },
        value1: r.value1,
        fault: r.fault,
        connect: r.connect,
        distanceCm: r.distanceCm,
        waterLevelCm: r.waterLevelCm,
        waterLevelPct: r.waterLevelPct,
        isValid: Boolean(r.isValid),
        quality: r.quality,
        rejectionReason: r.rejectionReason,
        observationSeq: r.observationSeq,
      };
    });

    return {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      items,
    };
  }

  async previewDeleteAdminHistoryByRange(opts: {
    from: string;
    to: string;
    deviceId?: string;
    sensorSlot?: number;
    validity?: 'all' | 'valid' | 'invalid';
  }) {
    if (!opts.from || !opts.to) {
      throw new BadRequestException('Both "from" and "to" timestamps are required');
    }
    const fromDt = new Date(opts.from);
    const toDt = new Date(opts.to);
    if (Number.isNaN(fromDt.getTime()) || Number.isNaN(toDt.getTime()) || fromDt > toDt) {
      throw new BadRequestException('Invalid date/time range');
    }
    await this.flushBatches();
    const count = await this.buildAdminHistoryFilterQuery(opts).getCount();
    return {
      count,
      from: fromDt.toISOString(),
      to: toDt.toISOString(),
    };
  }

  async deleteAdminHistorySelected(user: AuthUser, ids: string[]) {
    if (!this.adminHistoryRepo) {
      throw new BadRequestException('Admin register history repository unavailable');
    }
    const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('No history record IDs provided');
    }
    if (uniqueIds.length > 500) {
      throw new BadRequestException('Cannot delete more than 500 rows in a single batch');
    }

    const res = await this.adminHistoryRepo.delete({ id: In(uniqueIds) });
    const deleted = Number(res.affected ?? 0);

    await this.auditLogsService?.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'DELETE_ADMIN_HISTORY_SELECTED',
      entityType: 'admin_register_history',
      entityId: uniqueIds[0],
      updatedValues: { requestedCount: uniqueIds.length, deleted },
    });

    return { deleted };
  }

  async deleteAdminHistoryByRange(
    user: AuthUser,
    opts: {
      from: string;
      to: string;
      deviceId?: string;
      sensorSlot?: number;
      validity?: 'all' | 'valid' | 'invalid';
    },
  ) {
    if (!this.adminHistoryRepo) {
      throw new BadRequestException('Admin register history repository unavailable');
    }
    const preview = await this.previewDeleteAdminHistoryByRange(opts);
    if (preview.count === 0) {
      return { deleted: 0, from: preview.from, to: preview.to };
    }

    const qb = this.adminHistoryRepo
      .createQueryBuilder()
      .delete()
      .from(AdminRegisterHistory)
      .where('julianday(observed_at_utc) >= julianday(:fromIso)', { fromIso: preview.from })
      .andWhere('julianday(observed_at_utc) <= julianday(:toIso)', { toIso: preview.to });

    if (opts.deviceId && opts.deviceId.trim()) {
      qb.andWhere('device_id = :deviceId', { deviceId: opts.deviceId.trim() });
    }
    if (opts.sensorSlot !== undefined && Number.isInteger(opts.sensorSlot)) {
      qb.andWhere('sensor_slot = :sensorSlot', { sensorSlot: opts.sensorSlot });
    }
    if (opts.validity === 'valid') {
      qb.andWhere('is_valid = 1');
    } else if (opts.validity === 'invalid') {
      qb.andWhere('is_valid = 0');
    }

    const res = await qb.execute();
    const deleted = Number(res.affected ?? 0);

    await this.auditLogsService?.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'DELETE_ADMIN_HISTORY_RANGE',
      entityType: 'admin_register_history',
      entityId: opts.deviceId || 'all-devices',
      updatedValues: {
        from: preview.from,
        to: preview.to,
        deviceId: opts.deviceId || null,
        sensorSlot: opts.sensorSlot ?? null,
        validity: opts.validity || 'all',
        deleted,
      },
    });

    return { deleted, from: preview.from, to: preview.to };
  }
}
